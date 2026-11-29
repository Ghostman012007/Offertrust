import { handleCreateFraudReport, handleListFraudReports } from "@/lib/evidence/service";

export async function GET(request: Request): Promise<Response> {
  return handleListFraudReports(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleCreateFraudReport(request);
}
