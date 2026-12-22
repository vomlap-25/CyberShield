require("dotenv").config();
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const path = require("path");
const fs = require("fs");
const { supabase, verifySupabaseConnection } = require("./database");
const { analyzeUrl, analyzeMessage } = require("./scanner");

const app = express();

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;
const PUBLIC_FOLDER = path.join(__dirname, "public");

if (!SESSION_SECRET) {
    console.error("SESSION_SECRET is missing in environment variables!");
    process.exit(1);
}

if (!fs.existsSync(PUBLIC_FOLDER)) {
    console.error("Public folder not found!");
    process.exit(1);
}

if (!fs.existsSync(path.join(PUBLIC_FOLDER, "index.html"))) {
    console.error("index.html not found!");
    process.exit(1);
}

// Render / reverse-proxy support
if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}

// Basic security headers
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

// Body parsers
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false }));

// Session configuration
app.use(session({
    name: "cybershield.sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000
    }
}));

// Auth helpers
function requirePageAuth(req, res, next) {
    if (!req.session || !req.session.userId) {
        return res.redirect("/login.html");
    }
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    next();
}

function requireApiAuth(req, res, next) {
    if (!req.session || !req.session.userId) {
        return res.status(401).json({
            message: "Authentication required. Please sign in first."
        });
    }
    res.setHeader("Cache-Control", "no-store");
    next();
}

function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function truncatePreview(text, maxLen = 140) {
    const clean = String(text).replace(/\s+/g, " ").trim();
    if (clean.length <= maxLen) {
        return clean;
    }
    return clean.slice(0, maxLen - 3) + "...";
}

// ==========================================
// PUBLIC PAGES
// ==========================================

app.get(["/", "/index.html"], (req, res) => {
    res.sendFile(path.join(PUBLIC_FOLDER, "index.html"));
});

app.get(["/login", "/login.html"], (req, res) => {
    if (req.session && req.session.userId) {
        return res.redirect("/dashboard.html");
    }
    res.sendFile(path.join(PUBLIC_FOLDER, "login.html"));
});

app.get(["/signup", "/signup.html"], (req, res) => {
    if (req.session && req.session.userId) {
        return res.redirect("/dashboard.html");
    }
    res.sendFile(path.join(PUBLIC_FOLDER, "signup.html"));
});

// ==========================================
// PROTECTED PAGES
// ==========================================

app.get(["/dashboard", "/dashboard.html"], requirePageAuth, (req, res) => {
    res.sendFile(path.join(PUBLIC_FOLDER, "dashboard.html"));
});

app.get(["/url-scanner", "/url-scanner.html"], requirePageAuth, (req, res) => {
    res.sendFile(path.join(PUBLIC_FOLDER, "url-scanner.html"));
});

app.get(["/message-scanner", "/message-scanner.html"], requirePageAuth, (req, res) => {
    res.sendFile(path.join(PUBLIC_FOLDER, "message-scanner.html"));
});

app.get(["/awareness", "/awareness.html"], requirePageAuth, (req, res) => {
    res.sendFile(path.join(PUBLIC_FOLDER, "awareness.html"));
});

// Static assets (mounted after protected page routes so HTML files cannot bypass auth)
app.use(express.static(PUBLIC_FOLDER, {
    index: false
}));

// ==========================================
// AUTHENTICATION ENDPOINTS
// ==========================================

app.post("/signup", async (req, res) => {
    const rawName = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const rawEmail = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!rawName || !rawEmail || !password) {
        return res.status(400).json({
            message: "Please fill in your name, email, and password."
        });
    }

    if (rawName.length < 2 || rawName.length > 100) {
        return res.status(400).json({
            message: "Name must be between 2 and 100 characters."
        });
    }

    if (!isValidEmail(rawEmail)) {
        return res.status(400).json({
            message: "Please enter a valid email address."
        });
    }

    if (password.length < 6) {
        return res.status(400).json({
            message: "Password must contain at least 6 characters."
        });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 12);

        const { data: user, error } = await supabase
            .from("users")
            .insert({
                name: rawName,
                email: rawEmail,
                password: hashedPassword
            })
            .select("id, name, email")
            .single();

        if (error) {
            if (error.code === "23505") {
                return res.status(409).json({
                    message: "An account with this email is already registered."
                });
            }
            console.error("Signup Supabase error:", error);
            return res.status(500).json({
                message: "Unable to create account right now. Please try again."
            });
        }

        res.status(201).json({
            message: "Account created successfully! Redirecting to sign in...",
            user
        });
    } catch (error) {
        console.error("Signup error:", error);
        res.status(500).json({
            message: "Unable to create account right now. Please try again."
        });
    }
});

app.post("/login", async (req, res) => {
    const rawEmail = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!rawEmail || !password) {
        return res.status(400).json({
            message: "Please enter both your email and password."
        });
    }

    if (!isValidEmail(rawEmail)) {
        return res.status(400).json({
            message: "Please enter a valid email address."
        });
    }

    try {
        const { data: user, error } = await supabase
            .from("users")
            .select("id, name, email, password")
            .eq("email", rawEmail)
            .maybeSingle();

        if (error) {
            console.error("Login Supabase error:", error);
            return res.status(500).json({
                message: "Unable to sign in right now. Please try again."
            });
        }

        if (!user) {
            return res.status(401).json({
                message: "Invalid email or password."
            });
        }

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
            return res.status(401).json({
                message: "Invalid email or password."
            });
        }

        req.session.regenerate((regenError) => {
            if (regenError) {
                console.error("Session regenerate error:", regenError);
                return res.status(500).json({
                    message: "Login failed. Please try again."
                });
            }

            req.session.userId = user.id;
            req.session.userName = user.name;
            req.session.userEmail = user.email;

            req.session.save((saveError) => {
                if (saveError) {
                    console.error("Session save error:", saveError);
                    return res.status(500).json({
                        message: "Session could not be saved. Please try again."
                    });
                }

                res.json({
                    message: "Login successful!",
                    user: {
                        id: user.id,
                        name: user.name,
                        email: user.email
                    }
                });
            });
        });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({
            message: "Unable to sign in right now. Please try again."
        });
    }
});

app.get("/me", requireApiAuth, (req, res) => {
    res.json({
        id: req.session.userId,
        name: req.session.userName,
        email: req.session.userEmail
    });
});

app.post("/logout", (req, res) => {
    if (!req.session) {
        res.clearCookie("cybershield.sid");
        return res.json({ message: "Logged out successfully!" });
    }

    req.session.destroy((error) => {
        if (error) {
            console.error("Logout error:", error);
            return res.status(500).json({
                message: "Logout failed. Please try again."
            });
        }

        res.clearCookie("cybershield.sid");
        res.json({
            message: "Logged out successfully!"
        });
    });
});

// ==========================================
// SCANNER & DASHBOARD API ENDPOINTS
// ==========================================

app.post("/api/scan/url", requireApiAuth, async (req, res) => {
    const rawUrl = req.body && req.body.url;

    let analysis;
    try {
        analysis = analyzeUrl(rawUrl);
    } catch (validationError) {
        return res.status(400).json({
            message: validationError.message
        });
    }

    try {
        const preview = truncatePreview(analysis.normalizedUrl || rawUrl, 160);

        const { data: saved, error } = await supabase
            .from("scans")
            .insert({
                user_id: req.session.userId,
                scan_type: "url",
                target_preview: preview,
                risk_level: analysis.riskLevel,
                risk_score: analysis.score,
                indicators: analysis.indicators,
                summary: analysis.summary
            })
            .select("id, created_at")
            .single();

        if (error) {
            console.error("URL scan Supabase error:", error);
            return res.status(500).json({
                message: "Scan completed, but failed to save scan record. Please try again."
            });
        }

        res.json({
            scanId: saved.id,
            createdAt: saved.created_at,
            scanType: "url",
            targetPreview: preview,
            ...analysis
        });
    } catch (error) {
        console.error("URL scan persistence error:", error);
        res.status(500).json({
            message: "Scan completed, but failed to save scan record. Please try again."
        });
    }
});

app.post("/api/scan/message", requireApiAuth, async (req, res) => {
    const rawMessage = req.body && req.body.message;

    let analysis;
    try {
        analysis = analyzeMessage(rawMessage);
    } catch (validationError) {
        return res.status(400).json({
            message: validationError.message
        });
    }

    try {
        const preview = truncatePreview(rawMessage, 140);

        const { data: saved, error } = await supabase
            .from("scans")
            .insert({
                user_id: req.session.userId,
                scan_type: "message",
                target_preview: preview,
                risk_level: analysis.riskLevel,
                risk_score: analysis.score,
                indicators: analysis.indicators,
                summary: analysis.summary
            })
            .select("id, created_at")
            .single();

        if (error) {
            console.error("Message scan Supabase error:", error);
            return res.status(500).json({
                message: "Analysis completed, but failed to save scan record. Please try again."
            });
        }

        res.json({
            scanId: saved.id,
            createdAt: saved.created_at,
            scanType: "message",
            targetPreview: preview,
            ...analysis
        });
    } catch (error) {
        console.error("Message scan persistence error:", error);
        res.status(500).json({
            message: "Analysis completed, but failed to save scan record. Please try again."
        });
    }
});

app.get("/api/dashboard", requireApiAuth, async (req, res) => {
    try {
        const [allScansRes, recentScansRes] = await Promise.all([
            supabase
                .from("scans")
                .select("risk_level, scan_type")
                .eq("user_id", req.session.userId),
            supabase
                .from("scans")
                .select("id, scan_type, target_preview, risk_level, risk_score, summary, created_at")
                .eq("user_id", req.session.userId)
                .order("created_at", { ascending: false })
                .limit(10)
        ]);

        if (allScansRes.error || recentScansRes.error) {
            console.error(
                "Dashboard Supabase error:",
                allScansRes.error || recentScansRes.error
            );
            return res.status(500).json({
                message: "Unable to load dashboard statistics."
            });
        }

        const rows = allScansRes.data || [];
        let safeCount = 0;
        let suspiciousCount = 0;
        let dangerousCount = 0;
        let urlScans = 0;
        let messageScans = 0;

        for (const row of rows) {
            if (row.risk_level === "safe") safeCount++;
            else if (row.risk_level === "suspicious") suspiciousCount++;
            else if (row.risk_level === "dangerous") dangerousCount++;

            if (row.scan_type === "url") urlScans++;
            else if (row.scan_type === "message") messageScans++;
        }

        res.json({
            user: {
                id: req.session.userId,
                name: req.session.userName,
                email: req.session.userEmail
            },
            stats: {
                totalScans: rows.length,
                safeCount,
                suspiciousCount,
                dangerousCount,
                urlScans,
                messageScans
            },
            recentScans: recentScansRes.data || []
        });
    } catch (error) {
        console.error("Dashboard stats error:", error);
        res.status(500).json({
            message: "Unable to load dashboard statistics."
        });
    }
});

app.get("/api/scans", requireApiAuth, async (req, res) => {
    const typeFilter = req.query.type === "url" || req.query.type === "message" ? req.query.type : null;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(25, Math.floor(rawLimit)) : 8;

    try {
        let query = supabase
            .from("scans")
            .select("id, scan_type, target_preview, risk_level, risk_score, summary, created_at")
            .eq("user_id", req.session.userId)
            .order("created_at", { ascending: false })
            .limit(limit);

        if (typeFilter) {
            query = query.eq("scan_type", typeFilter);
        }

        const { data, error } = await query;

        if (error) {
            console.error("Scan history Supabase error:", error);
            return res.status(500).json({
                message: "Unable to load scan history."
            });
        }

        res.json({ scans: data || [] });
    } catch (error) {
        console.error("Scan history error:", error);
        res.status(500).json({
            message: "Unable to load scan history."
        });
    }
});

// Fallback for unknown API routes
app.use("/api", (req, res) => {
    res.status(404).json({ message: "API endpoint not found." });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error("Unhandled server error:", err);
    if (req.path.startsWith("/api/")) {
        return res.status(500).json({ message: "Internal server error." });
    }
    res.status(500).send("Internal server error.");
});

// ==========================================
// DATABASE VERIFICATION & SERVER STARTUP
// ==========================================

async function startServer() {
    try {
        await verifySupabaseConnection();
        console.log("CyberShield Supabase Connected & Schema Verified!");

        app.listen(PORT, () => {
            console.log(`CyberShield server running at http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error("Supabase setup failed:", error.message || error);
        process.exit(1);
    }
}

if (require.main === module) {
    startServer();
}

module.exports = { app, startServer };
