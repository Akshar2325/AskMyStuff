from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

Values = dict[str, str | int]


class AppError(Exception):
    """An error with a message that is safe and useful to show to the user.

    The website shows it in other languages. It finds the text by the code, so a code has one
    meaning, and what changes in the text, such as a limit, is in `values` too.
    """

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        headers: dict[str, str] | None = None,
        values: Values | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.headers = headers
        self.values = values


def not_found(what: str) -> AppError:
    return AppError(404, "not_found", f"{what} not found", values={"what": what.lower()})


def error_body(code: str, message: str, values: Values | None = None) -> dict:
    return {"error": {"code": code, "message": message} | ({"values": values} if values else {})}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError) -> JSONResponse:
        body = error_body(exc.code, exc.message, exc.values)
        return JSONResponse(body, exc.status, headers=exc.headers)

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(error_body("http_error", str(exc.detail)), exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0]
        field = str(first["loc"][-1]) if first.get("loc") else "request"
        message = f"{field.capitalize()}: {first['msg'].removeprefix('Value error, ')}"
        return JSONResponse(error_body("invalid_request", message, {"field": field}), 422)
