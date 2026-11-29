import { handleApplyCompany, handleListCompanies } from "@/lib/companies/service";

export async function GET(request: Request): Promise<Response> {
  return handleListCompanies(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleApplyCompany(request);
}
