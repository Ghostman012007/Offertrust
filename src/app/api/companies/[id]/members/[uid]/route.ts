import { handleRevokeCompanyMember } from "@/lib/companies/service";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; uid: string }> },
): Promise<Response> {
  const { id, uid } = await context.params;
  return handleRevokeCompanyMember(request, id, uid);
}
