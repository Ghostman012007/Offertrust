import { handleGetCurrentUser, handleUpdateCurrentUser } from "@/lib/auth/service";

export async function GET(request: Request): Promise<Response> {
  return handleGetCurrentUser(request);
}

export async function PATCH(request: Request): Promise<Response> {
  return handleUpdateCurrentUser(request);
}
