import { handleListMyOffers, handleUploadOffer } from "@/lib/offers/service";

export async function GET(request: Request): Promise<Response> {
  return handleListMyOffers(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleUploadOffer(request);
}
