import { handleGetUserById } from "@/lib/companies/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ uid: string }> },
): Promise<Response> {
  const { uid } = await context.params;
  return handleGetUserById(request, uid);
}
