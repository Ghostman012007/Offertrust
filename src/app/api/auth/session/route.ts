import { handleCreateSession } from "@/lib/auth/service";

export async function POST(request: Request): Promise<Response> {
  return handleCreateSession(request);
}
