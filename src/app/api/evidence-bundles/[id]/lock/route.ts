import { handleLockEvidenceBundle } from "@/lib/evidence/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleLockEvidenceBundle(request, id);
}
