import { handleReviewCompany } from "@/lib/companies/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleReviewCompany(request, id);
}
