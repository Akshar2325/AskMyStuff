from app.core.errors import Values


class UnreadableFile(Exception):
    """The file cannot be processed. The message is shown to the user and there is no retry.

    The code and the values are for an error that is answered at once, like those of AppError.
    """

    def __init__(self, message: str, code: str = "unreadable", values: Values | None = None):
        super().__init__(message)
        self.code = code
        self.values = values
