import { resolveTxt } from "node:dns/promises";

export interface DnsResolverGateway {
  resolveTxtRecords(domain: string): Promise<string[]>;
}

const DNS_TIMEOUT_MS = 5000;

export function createNodeDnsResolver(): DnsResolverGateway {
  return {
    async resolveTxtRecords(domain: string): Promise<string[]> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("DNS TXT lookup timed out.")), DNS_TIMEOUT_MS);
        });

        const records = await Promise.race([resolveTxt(domain), timeoutPromise]);
        return records.map((chunks) => chunks.join(""));
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    },
  };
}
