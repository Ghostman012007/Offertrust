import { handleAcceptInvite } from "@/lib/companies/service";

export async function POST(request: Request): Promise<Response> {
  return handleAcceptInvite(request);
}
