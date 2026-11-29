import { handleRegister } from "@/lib/auth/service";

export async function POST(request: Request): Promise<Response> {
  return handleRegister(request);
}
