import {
  handleListCompanyGroundTruthOffers,
  handleRegisterCompanyGroundTruthOffer,
} from "@/lib/offers/service";

export async function GET(request: Request): Promise<Response> {
  return handleListCompanyGroundTruthOffers(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleRegisterCompanyGroundTruthOffer(request);
}
