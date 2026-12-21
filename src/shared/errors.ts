/** Central application error with an HTTP status and stable code. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message: string) => new AppError(400, "BAD_REQUEST", message);
export const unauthorized = (message = "Chưa đăng nhập hoặc phiên đã hết hạn.") =>
  new AppError(401, "UNAUTHORIZED", message);
export const forbidden = (message = "Không có quyền truy cập.") =>
  new AppError(403, "FORBIDDEN", message);
export const notFound = (message = "Không tìm thấy tài nguyên.") =>
  new AppError(404, "NOT_FOUND", message);
export const conflict = (message: string, code = "CONFLICT") => new AppError(409, code, message);
export const unprocessable = (message: string, code = "VALIDATION_ERROR") =>
  new AppError(422, code, message);

/** Maps unknown errors to a safe JSON response without leaking internals. */
export function errorToResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
  }
  if (error instanceof Error && error.name === "ZodError") {
    return Response.json(
      { error: { code: "VALIDATION_ERROR", message: "Dữ liệu không hợp lệ." } },
      { status: 422 },
    );
  }
  // Never expose stack traces / DB details to clients.
  console.error("[edumind] unhandled error", error);
  return Response.json(
    { error: { code: "INTERNAL_ERROR", message: "Đã xảy ra lỗi. Vui lòng thử lại." } },
    { status: 500 },
  );
}
