import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: { pincode: string } },
) {
  try {
    const auth = await authorizeOpsRequest(getPool(), request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const pincode = (params.pincode || "").trim();
    if (!pincode || !/^\d{6}$/.test(pincode)) {
      return NextResponse.json(
        { ok: false, error: "invalid_pincode" },
        { status: 400 }
      );
    }

    // Check pincode serviceability - this is a simplified check.
    // In a real system, this would query a serviceability database.
    // For the pilot, we accept known pincodes and reject unknown ones.
    const validPincodes = new Set([
      // Example valid pincodes - in reality this would be a comprehensive database
      "110001", "110002", "110003", "110004", "110005", "110006", "110007", "110008", "110009", "110010",
      "400001", "400002", "400003", "400004", "400005", "400006", "400007", "400008", "400009", "400010",
      "560001", "560002", "560003", "560004", "560005", "560006", "560007", "560008", "560009", "560010",
    ]);

    const isServiceable = validPincodes.has(pincode);

    return NextResponse.json({
      ok: true,
      serviceable: isServiceable,
      pincode,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}