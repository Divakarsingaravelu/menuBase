import type { PlatformKey, SyncStatus } from '../db.js';

export interface OutboundCatalogMutation {
  userId: string;
  brandId: string;
  menuItemId: string;
  itemName: string;
  price: number;
  inStock: boolean;
  platform: PlatformKey;
}

export interface ConnectorSyncResult {
  status: SyncStatus;
  latencyMs: number;
  message: string;
  externalRef?: string;
}

/**
 * Plug-in interface for live delivery-platform aggregators (Petpooja, UrbanPiper)
 * or direct Swiggy / Zomato / Uber Eats / DoorDash partner APIs.
 */
export interface DeliveryConnectorAdapter {
  readonly name: string;
  readonly simulated: boolean;
  pushMutation(mutation: OutboundCatalogMutation): Promise<ConnectorSyncResult>;
}

export class SimulatedConnectorAdapter implements DeliveryConnectorAdapter {
  readonly name = 'local-simulated';
  readonly simulated = true;

  async pushMutation(mutation: OutboundCatalogMutation): Promise<ConnectorSyncResult> {
    const latencyMs = 95 + Math.floor(Math.random() * 180);
    return {
      status: 'synced',
      latencyMs,
      message: `${mutation.platform} (simulated): ${mutation.inStock ? 'in stock' : '86 / out of stock'} acknowledged.`,
    };
  }
}

export function getActiveConnectorAdapter(): DeliveryConnectorAdapter {
  // Swap here when PETPOOJA_API_KEY / URBANPIPER_API_KEY / direct partner credentials are configured.
  return new SimulatedConnectorAdapter();
}
