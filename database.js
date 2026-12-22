const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is missing in environment variables!");
    process.exit(1);
}

function resolveSslConfig(connectionString) {
    if (process.env.DB_SSL === "false") {
        return false;
    }

    try {
        const parsed = new URL(connectionString);
        const hostname = (parsed.hostname || "").toLowerCase();
        const sslMode = (parsed.searchParams.get("sslmode") || "").toLowerCase();

        if (sslMode === "disable") {
            return false;
        }

        const isLocalHost =
            hostname === "localhost" ||
            hostname === "127.0.0.1" ||
            hostname === "::1";

        if (isLocalHost && sslMode !== "require" && sslMode !== "verify-full") {
            return false;
        }
    } catch {
        // Fall through to default SSL configuration for non-standard URLs
    }

    return {
        rejectUnauthorized: false
    };
}

const db = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: resolveSslConfig(process.env.DATABASE_URL)
});

module.exports = db;
