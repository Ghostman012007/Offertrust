import { handleReadConsentedOffer } from "@/lib/consent/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ offerId: string }> },
): Promise<Response> {
  const { offerId } = await context.params;
  return handleReadConsentedOffer(request, offerId);
}
