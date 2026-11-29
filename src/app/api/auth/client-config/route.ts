import { NextResponse } from "next/server";
import { inspectFirebaseConfigurationStatus } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const status = inspectFirebaseConfigurationStatus(
      process.env as Record<string, string | undefined>,
    );

    const missingParts: string[] = [];
    if (!status.clientConfigured) {
      missingParts.push(
        `Client Firebase web keys (${status.missingClientKeys.join(", ") || "NEXT_PUBLIC_FIREBASE_*"})`,
      );
    }
    if (!status.serverConfigured) {
      missingParts.push(
        `Server Firebase Admin keys (${status.missingServerKeys.join(", ") || "FIREBASE_*"})`,
      );
    }

    return NextResponse.json(
      {
        clientConfigured: status.clientConfigured,
        serverConfigured: status.serverConfigured,
        clientConfig: status.clientConfig,
        missingClientKeys: status.missingClientKeys,
        missingServerKeys: status.missingServerKeys,
        message:
          missingParts.length > 0
            ? `Firebase is not fully configured in .env.local. Missing or placeholder values for: ${missingParts.join(" and ")}.`
            : null,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        clientConfigured: false,
        serverConfigured: false,
        clientConfig: null,
        missingClientKeys: [],
        missingServerKeys: [],
        message: "Unable to read Firebase environment configuration.",
      },
      { status: 500 },
    );
  }
}
