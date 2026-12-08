import type { ContractVersion } from '@trustlayer/shared-types';
import { CONTRACT_VERSION } from '@trustlayer/shared-types';

export interface ApiClientConfig {
  baseUrl: string;
  contractVersion?: ContractVersion;
}

export function createApiClientConfig(baseUrl: string): ApiClientConfig {
  return {
    baseUrl,
    contractVersion: CONTRACT_VERSION,
  };
}
