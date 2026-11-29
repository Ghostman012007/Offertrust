import { handleGetHrWorkspace } from "@/lib/companies/service";

export async function GET(request: Request): Promise<Response> {
  return handleGetHrWorkspace(request);
}
