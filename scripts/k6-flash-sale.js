import http from "k6/http";
import { check } from "k6";

export const options = {
  vus: 40,
  iterations: 1000,
};

const BASE_URL = __ENV.APP_URL || "http://localhost:3000";
const VARIANT_ID = __ENV.VARIANT_ID || "";

export default function () {
  const res = http.post(
    `${BASE_URL}/api/reservations`,
    JSON.stringify({
      variantId: VARIANT_ID,
      buyerId: `k6-buyer-${__VU}-${__ITER}`,
      quantity: 1,
    }),
    { headers: { "Content-Type": "application/json" } }
  );
  check(res, {
    "status is 201 or 409": (r) => r.status === 201 || r.status === 409,
  });
}
