import { handleRespondConsentRequest } from "@/lib/consent/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleRespondConsentRequest(request, id);
}
