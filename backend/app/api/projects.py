import uuid

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, Db
from app.core.errors import AppError, not_found
from app.db.models import Document, Project, Thread

router = APIRouter(prefix="/projects", tags=["projects"])

MAX_PROJECTS = 50


class ProjectName(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    def clean(self) -> str:
        name = " ".join(self.name.split())
        if not name:
            raise AppError(422, "empty_project_name", "Give the project a name.")
        return name


async def own_project(db: AsyncSession, current: CurrentUser, project_id: uuid.UUID) -> Project:
    project = await db.get(Project, project_id)
    if not project or project.workspace_id != current.workspace_id:
        raise not_found("Project")
    return project


def project_out(project: Project) -> dict:
    return {
        "id": str(project.id),
        "name": project.name,
        "created_at": project.created_at.isoformat(),
    }


@router.post("", status_code=201)
async def create_project(body: ProjectName, current: CurrentUser, db: Db) -> dict:
    count = await db.scalar(
        select(func.count())
        .select_from(Project)
        .where(Project.workspace_id == current.workspace_id)
    )
    if count >= MAX_PROJECTS:
        raise AppError(
            409,
            "too_many_projects",
            f"You can keep {MAX_PROJECTS} projects. Delete one first.",
            values={"limit": MAX_PROJECTS},
        )
    project = Project(workspace_id=current.workspace_id, name=body.clean())
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return project_out(project)


@router.get("")
async def list_projects(current: CurrentUser, db: Db) -> list[dict]:
    files = (
        select(func.count())
        .where(Document.project_id == Project.id, Document.sha256.is_not(None))
        .correlate(Project)
        .scalar_subquery()
    )
    chats = (
        select(func.count())
        .where(Thread.project_id == Project.id)
        .correlate(Project)
        .scalar_subquery()
    )
    rows = await db.execute(
        select(Project, files, chats)
        .where(Project.workspace_id == current.workspace_id)
        .order_by(Project.created_at.desc())
    )
    return [project_out(p) | {"files": f, "chats": c} for p, f, c in rows]


@router.patch("/{project_id}")
async def rename_project(
    project_id: uuid.UUID, body: ProjectName, current: CurrentUser, db: Db
) -> dict:
    project = await own_project(db, current, project_id)
    project.name = body.clean()
    await db.commit()
    return project_out(project)


@router.delete("/{project_id}", status_code=204)
async def delete_project(project_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    """Deletes the project and its chats. Its files stay, outside any project."""
    await db.delete(await own_project(db, current, project_id))
    await db.commit()
