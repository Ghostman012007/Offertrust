import { handleAssembleEvidenceBundle, handleListEvidenceBundles } from "@/lib/evidence/service";

export async function GET(request: Request): Promise<Response> {
  return handleListEvidenceBundles(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleAssembleEvidenceBundle(request);
}
