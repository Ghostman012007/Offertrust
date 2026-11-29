import { handleAdminUpdateUserStatus } from "@/lib/companies/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ uid: string }> },
): Promise<Response> {
  const { uid } = await context.params;
  return handleAdminUpdateUserStatus(request, uid);
}
