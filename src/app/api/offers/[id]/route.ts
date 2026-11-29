import { handleGetMyOfferById } from "@/lib/offers/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleGetMyOfferById(request, id);
}
