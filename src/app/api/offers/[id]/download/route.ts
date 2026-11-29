import { handleDownloadMyOfferPdf } from "@/lib/offers/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleDownloadMyOfferPdf(request, id);
}
