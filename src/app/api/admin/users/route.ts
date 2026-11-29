import { handleAdminListUsers } from "@/lib/companies/service";

export async function GET(request: Request): Promise<Response> {
  return handleAdminListUsers(request);
}
