import { handleCreateBlacklistDecision, handleListBlacklistRecords } from "@/lib/evidence/service";

export async function GET(request: Request): Promise<Response> {
  return handleListBlacklistRecords(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleCreateBlacklistDecision(request);
}
