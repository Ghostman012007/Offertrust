import { handleCreateConsentRequest, handleListConsentRequests } from "@/lib/consent/service";

export async function GET(request: Request): Promise<Response> {
  return handleListConsentRequests(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleCreateConsentRequest(request);
}
