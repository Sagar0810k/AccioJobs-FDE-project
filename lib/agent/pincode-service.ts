import { Pool } from "pg";
import { getEnv } from "@/lib/env";

type DbQueryer = Pick<Pool, "query">;

export type PincodeServiceabilityResult = {
  serviceable: boolean;
  reason?: string;
};

/** Check if a pincode is serviceable for a given tenant.
 *  In pilot: checks against a hardcoded list.
 *  Production: would query a serviceability DB table.
 */
export async function checkPincodeServiceability(
  db: DbQueryer,
  pincode: string,
  tenantId: string,
): Promise<PincodeServiceabilityResult> {
  // Pilot: validate format + check against known list
  if (!/^\d{6}$/.test(pincode)) {
    return { serviceable: false, reason: "invalid_format" };
  }

  // Pilot list of serviceable pincodes (representative Indian pincodes)
  const serviceablePincodes = new Set([
    "110001", "110002", "110003", "110004", "110005",
    "400001", "400002", "400003", "400004",
    "560001", "560002", "560003", "560004",
  ]);

  if (serviceablePincodes.has(pincode)) {
    return { serviceable: true };
  }

  // Check if pincode exists in tenant's serviceable list (would be in DB)
  // For pilot, return not serviceable for unknown pincodes
  return { serviceable: false, reason: "not_in_serviceable_list" };
}

/** Orchestrator helper: return a control signal to check pincode serviceability.
 *  Contract: caller must re-call handleMessage with the same message/state
 *  plus pincodeCheck bound to the pincode. No action or state transition.
 */
export function getPincodeCheckSignal(pincode: string): {
  type: "check_pincode";
  pincode: string;
} {
  return { type: "check_pincode", pincode };
}