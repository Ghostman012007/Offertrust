import { handleGetCandidateAccessHistory } from "@/lib/consent/service";

export async function GET(request: Request): Promise<Response> {
  return handleGetCandidateAccessHistory(request);
}
