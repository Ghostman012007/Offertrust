import { handleListMyNotifications } from "@/lib/evidence/service";

export async function GET(request: Request): Promise<Response> {
  return handleListMyNotifications(request);
}
