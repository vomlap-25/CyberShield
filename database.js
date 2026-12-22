const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim();
const SUPABASE_KEY = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
).trim();

if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error(
        "Supabase configuration missing! Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env."
    );
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
        autoRefreshToken: false,
        persistSession: false
    }
});

async function verifySupabaseConnection() {
    const { error: usersError } = await supabase
        .from("users")
        .select("id")
        .limit(1);

    if (usersError) {
        if (usersError.code === "PGRST205" || usersError.code === "42P01") {
            throw new Error(
                "Supabase tables not found. Run supabase/schema.sql in your Supabase SQL Editor first."
            );
        }
        throw new Error("Supabase connection check failed: " + usersError.message);
    }

    const { error: scansError } = await supabase
        .from("scans")
        .select("id")
        .limit(1);

    if (scansError) {
        if (scansError.code === "PGRST205" || scansError.code === "42P01") {
            throw new Error(
                "Supabase 'scans' table not found. Run supabase/schema.sql in your Supabase SQL Editor first."
            );
        }
        throw new Error("Supabase scans table check failed: " + scansError.message);
    }
}

module.exports = {
    supabase,
    verifySupabaseConnection
};
