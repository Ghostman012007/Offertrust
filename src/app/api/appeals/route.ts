import { handleCreateAppeal, handleListAppeals } from "@/lib/evidence/service";

export async function GET(request: Request): Promise<Response> {
  return handleListAppeals(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleCreateAppeal(request);
}
