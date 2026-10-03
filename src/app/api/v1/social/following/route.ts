import { socialCollection } from "@/features/connections/server/api/social";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = socialCollection("following");
