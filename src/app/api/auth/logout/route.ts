import { handleLogout } from "@/lib/auth/service";

export async function POST(request: Request): Promise<Response> {
  return handleLogout(request);
}
