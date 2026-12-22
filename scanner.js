/**
 * CyberShield Threat Analysis Engine
 * Heuristic inspection for URLs and suspicious messages.
 */

const URL_SHORTENERS = new Set([
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd",
    "buff.ly", "cutt.ly", "rb.gy", "shorturl.at", "s.id", "tiny.cc",
    "rebrand.ly", "lnkd.in", "soo.gd"
]);

const SUSPICIOUS_TLDS = new Set([
    "tk", "ml", "ga", "cf", "gq", "xyz", "top", "click", "zip",
    "mov", "loan", "work", "support", "cam", "rest", "buzz", "surf", "monster"
]);

const URL_SENSITIVE_KEYWORDS = [
    "login", "signin", "sign-in", "verify", "verification", "update",
    "secure", "account", "banking", "wallet", "kyc", "otp", "password",
    "reset", "confirm", "billing", "suspend", "suspended", "reward",
    "prize", "claim", "unlock", "refund", "webscr", "authenticate"
];

const BRAND_TARGETS = [
    { name: "paypal", officialDomains: ["paypal.com", "paypal.me"] },
    { name: "google", officialDomains: ["google.com", "accounts.google.com", "gmail.com"] },
    { name: "microsoft", officialDomains: ["microsoft.com", "live.com", "outlook.com", "office.com"] },
    { name: "apple", officialDomains: ["apple.com", "icloud.com"] },
    { name: "amazon", officialDomains: ["amazon.com", "amazon.in", "amazon.co.uk"] },
    { name: "netflix", officialDomains: ["netflix.com"] },
    { name: "whatsapp", officialDomains: ["whatsapp.com", "wa.me"] },
    { name: "instagram", officialDomains: ["instagram.com"] },
    { name: "facebook", officialDomains: ["facebook.com", "fb.com"] },
    { name: "sbi", officialDomains: ["sbi.co.in", "onlinesbi.sbi"] },
    { name: "hdfc", officialDomains: ["hdfcbank.com"] },
    { name: "icici", officialDomains: ["icicibank.com"] },
    { name: "axis", officialDomains: ["axisbank.com"] },
    { name: "paytm", officialDomains: ["paytm.com"] },
    { name: "phonepe", officialDomains: ["phonepe.com"] },
    { name: "chase", officialDomains: ["chase.com"] }
];

const MESSAGE_RULES = [
    {
        category: "Digital Arrest / Authority Impersonation",
        severity: "high",
        points: 40,
        phrases: [
            "digital arrest", "cyber police", "arrest warrant", "legal action",
            "court notice", "enforcement directorate", "narcotics bureau",
            "cbi officer", "police station", "money laundering", "parcel seized",
            "customs department", "case registered", "stay on video call"
        ],
        explanation: "Claims involving law enforcement, warrants, or 'digital arrest' are a hallmark of coercive extortion scams."
    },
    {
        category: "Credential & Financial Data Harvesting",
        severity: "high",
        points: 30,
        phrases: [
            "otp", "one time password", "cvv", "atm pin", "upi pin", "password",
            "passcode", "bank account", "netbanking", "credit card", "debit card",
            "aadhaar", "pan card", "social security", "seed phrase", "recovery phrase",
            "private key", "share your pin", "enter your details"
        ],
        explanation: "Requests sensitive authentication codes, banking credentials, identity numbers, or wallet recovery phrases."
    },
    {
        category: "Urgency & Account Threat Tactics",
        severity: "medium",
        points: 20,
        phrases: [
            "urgent", "immediately", "within 24 hours", "within 2 hours", "act now",
            "account suspended", "account blocked", "account will be closed",
            "kyc expired", "kyc update", "update your kyc", "verify your account",
            "unauthorized login", "last warning", "final notice", "expires today",
            "limited time"
        ],
        explanation: "Uses artificial urgency or fear of account suspension to pressure you into acting without verifying."
    },
    {
        category: "Payment, Fee & Crypto Demands",
        severity: "high",
        points: 25,
        phrases: [
            "send money", "wire transfer", "gift card", "registration fee",
            "processing fee", "security deposit", "transfer funds", "pay fine",
            "clear penalty", "usdt", "bitcoin", "crypto wallet", "tax refund",
            "electricity bill"
        ],
        explanation: "Asks for advance fees, gift cards, cryptocurrency, or urgent payments."
    },
    {
        category: "Prize, Lottery & Fake Job Lures",
        severity: "medium",
        points: 25,
        phrases: [
            "won a prize", "you have won", "lottery", "jackpot", "claim your reward",
            "free gift", "congratulations", "work from home", "part time job",
            "earn daily", "easy money", "guaranteed income", "no experience needed",
            "daily payout"
        ],
        explanation: "Promises unrealistic rewards, prizes, or effortless income commonly used in advance-fee and task scams."
    },
    {
        category: "Remote Access & Suspicious Call-To-Action",
        severity: "high",
        points: 30,
        phrases: [
            "anydesk", "teamviewer", "quicksupport", "rustdesk", "screen share",
            "install apk", "download apk", "click here", "tap this link",
            "click the link", "call immediately", "whatsapp this number"
        ],
        explanation: "Pushes remote-control apps, direct APK installs, or off-platform contact methods used by scammers."
    }
];

const SAFETY_DISCLAIMER =
    "Important: Automated pattern analysis cannot guarantee that any website or message is completely safe. New phishing domains and social engineering tactics may pass basic checks—always verify independently through official websites or apps.";

function classifyRisk(score) {
    const normalizedScore = Math.max(0, Math.min(100, Math.round(score)));

    if (normalizedScore >= 60) {
        return {
            riskLevel: "dangerous",
            verdict: "Dangerous",
            score: normalizedScore
        };
    }

    if (normalizedScore >= 25) {
        return {
            riskLevel: "suspicious",
            verdict: "Suspicious",
            score: normalizedScore
        };
    }

    return {
        riskLevel: "safe",
        verdict: "Safe",
        score: normalizedScore
    };
}

function isIpAddress(hostname) {
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (ipv4.test(hostname)) {
        return hostname.split(".").every((octet) => Number(octet) >= 0 && Number(octet) <= 255);
    }
    return hostname.startsWith("[") && hostname.endsWith("]");
}

function matchesOfficialDomain(hostname, officialDomains) {
    return officialDomains.some(
        (domain) => hostname === domain || hostname.endsWith("." + domain)
    );
}

function analyzeUrl(rawInput) {
    if (typeof rawInput !== "string") {
        throw new Error("Please provide a valid URL string.");
    }

    const trimmed = rawInput.trim();
    if (!trimmed) {
        throw new Error("Please enter a website URL to scan.");
    }

    if (trimmed.length > 2048) {
        throw new Error("URL is too long (maximum 2048 characters).");
    }

    const lowerRaw = trimmed.toLowerCase();
    const indicators = [];
    let score = 0;

    function addIndicator(severity, title, detail, points) {
        score += points;
        indicators.push({ severity, title, detail, points });
    }

    // Detect dangerous non-HTTP(S) schemes immediately
    if (/^(javascript|data|vbscript|file):/i.test(lowerRaw)) {
        addIndicator(
            "high",
            "Dangerous URI Scheme",
            "This link uses an executable or local URI scheme rather than a standard web address.",
            85
        );
        const classification = classifyRisk(score);
        return {
            ...classification,
            normalizedUrl: trimmed,
            hostname: "N/A",
            protocol: lowerRaw.split(":")[0] + ":",
            indicators,
            summary: "High-risk executable or non-standard link scheme detected. Do not open this link.",
            recommendations: [
                "Do not click or paste this link into a browser address bar.",
                "Delete the message containing this link."
            ],
            disclaimer: SAFETY_DISCLAIMER
        };
    }

    const hasExplicitScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed);
    const candidateUrl = hasExplicitScheme ? trimmed : "https://" + trimmed;

    let parsed;
    try {
        parsed = new URL(candidateUrl);
    } catch {
        throw new Error("Please enter a valid URL (for example, https://example.com).");
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        addIndicator(
            "high",
            "Unsupported or Unusual Protocol",
            `Detected protocol "${parsed.protocol}", which is atypical for standard web links.`,
            60
        );
    }

    const hostname = parsed.hostname.toLowerCase();
    if (!hostname || (!hostname.includes(".") && !isIpAddress(hostname) && hostname !== "localhost")) {
        throw new Error("Please enter a complete domain or URL (for example, https://example.com).");
    }

    // 1. Unencrypted HTTP
    if (hasExplicitScheme && parsed.protocol === "http:") {
        addIndicator(
            "medium",
            "Unencrypted HTTP Connection",
            "The link uses plain HTTP instead of HTTPS, meaning traffic is not encrypted.",
            20
        );
    } else if (!hasExplicitScheme) {
        addIndicator(
            "low",
            "No Protocol Specified",
            "No https:// prefix was provided; connection security could not be verified from the text alone.",
            5
        );
    }

    // 2. Embedded credentials (@)
    if (parsed.username || parsed.password || trimmed.includes("@")) {
        addIndicator(
            "high",
            "Embedded '@' Credential Trick",
            "URLs containing '@' can disguise the true destination host after the '@' symbol.",
            35
        );
    }

    // 3. Raw IP address host
    if (isIpAddress(hostname)) {
        addIndicator(
            "high",
            "Direct IP Address Hostname",
            "Legitimate consumer services rarely ask users to sign in via a raw IP address.",
            35
        );
    }

    // 4. Punycode / IDN homograph
    if (hostname.includes("xn--")) {
        addIndicator(
            "high",
            "Punycode / Homograph Domain",
            "Contains 'xn--' internationalized encoding, sometimes used to imitate trusted brand names.",
            30
        );
    }

    // 5. URL Shortener
    if (URL_SHORTENERS.has(hostname)) {
        addIndicator(
            "medium",
            "Shortened URL",
            `Uses link shortener (${hostname}), which hides the final destination until opened.`,
            25
        );
    }

    // 6. High-risk TLD
    const hostParts = hostname.split(".");
    const tld = hostParts[hostParts.length - 1];
    if (SUSPICIOUS_TLDS.has(tld)) {
        addIndicator(
            "medium",
            "High-Risk Top-Level Domain",
            `The .${tld} domain extension is frequently abused in disposable phishing campaigns.`,
            20
        );
    }

    // 7. Excessive subdomains or hyphens
    if (hostParts.length >= 4 && !isIpAddress(hostname)) {
        addIndicator(
            "medium",
            "Deep Subdomain Nesting",
            `Hostname has ${hostParts.length} levels (${hostname}), a pattern often used to mimic trusted domains.`,
            20
        );
    }

    const hyphenCount = (hostname.match(/-/g) || []).length;
    if (hyphenCount >= 3) {
        addIndicator(
            "low",
            "Multiple Hyphens in Domain",
            "Domains with several hyphens are common in lookalike or spoofed sites.",
            15
        );
    }

    // 8. Brand impersonation check
    const fullLower = parsed.href.toLowerCase();
    for (const brand of BRAND_TARGETS) {
        if (fullLower.includes(brand.name) && !matchesOfficialDomain(hostname, brand.officialDomains)) {
            addIndicator(
                "high",
                `Possible Brand Impersonation (${brand.name})`,
                `References "${brand.name}" while the domain (${hostname}) is not an official ${brand.name} domain.`,
                40
            );
            break;
        }
    }

    // 9. Sensitive phishing keywords in URL path/host/query
    const pathAndQuery = (hostname + parsed.pathname + parsed.search).toLowerCase();
    const matchedKeywords = URL_SENSITIVE_KEYWORDS.filter((kw) => pathAndQuery.includes(kw));
    if (matchedKeywords.length >= 2) {
        addIndicator(
            "medium",
            "Multiple Sensitive Action Keywords",
            `URL contains account/urgency keywords: ${matchedKeywords.slice(0, 4).join(", ")}.`,
            25
        );
    } else if (matchedKeywords.length === 1) {
        addIndicator(
            "low",
            "Sensitive Keyword in URL",
            `URL contains keyword "${matchedKeywords[0]}". Verify the domain before entering credentials.`,
            12
        );
    }

    // 10. Non-standard port
    if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
        addIndicator(
            "medium",
            "Non-Standard Web Port",
            `Targets port :${parsed.port} instead of standard web ports (80/443).`,
            15
        );
    }

    // 11. Excessively long URL or heavy percent-encoding
    const encodedMatches = (trimmed.match(/%[0-9a-fA-F]{2}/g) || []).length;
    if (trimmed.length > 130 || encodedMatches >= 6) {
        addIndicator(
            "low",
            "Long or Encoded URL Structure",
            "Unusually long or heavily encoded URLs can obscure tracking parameters or redirect targets.",
            12
        );
    }

    const classification = classifyRisk(score);

    let summary;
    let recommendations;

    if (classification.riskLevel === "dangerous") {
        summary = "Multiple high-risk phishing or obfuscation patterns were detected in this URL.";
        recommendations = [
            "Do not open this link or enter any passwords, OTPs, or payment details.",
            "Navigate directly to the service by typing its official address manually.",
            "If you received this via SMS or email, block and report the sender."
        ];
    } else if (classification.riskLevel === "suspicious") {
        summary = "Some suspicious patterns were detected. Treat this link with caution until independently verified.";
        recommendations = [
            "Double-check the exact spelling of the domain name before visiting.",
            "Avoid entering login credentials or financial information unless verified.",
            "Use an official app or bookmark rather than clicking unverified links."
        ];
    } else {
        summary = "No obvious automated threat indicators were detected, though automated checks cannot prove a site is safe.";
        recommendations = [
            "Confirm you trust the sender and recognize the exact domain name.",
            "Look for HTTPS and verify the domain before signing into any account.",
            "Never share OTPs or banking PINs even on sites that appear clean."
        ];
    }

    return {
        ...classification,
        normalizedUrl: parsed.href,
        hostname,
        protocol: parsed.protocol,
        indicators,
        summary,
        recommendations,
        disclaimer: SAFETY_DISCLAIMER
    };
}

function extractUrlsFromText(text) {
    const regex = /\b((?:https?:\/\/|www\.)[^\s<>"'`]+|[a-zA-Z0-9-]+\.(?:com|in|org|net|co|io|xyz|top|tk|ml|ga|cf|gq|click|zip|info|biz)(?:\/[^\s<>"'`]*)?)/gi;
    const matches = text.match(regex) || [];
    const unique = [];
    const seen = new Set();

    for (const raw of matches) {
        const cleaned = raw.replace(/[.,!?;:)\]]+$/, "");
        if (cleaned && !seen.has(cleaned.toLowerCase())) {
            seen.add(cleaned.toLowerCase());
            unique.push(cleaned);
        }
        if (unique.length >= 5) {
            break;
        }
    }

    return unique;
}

function analyzeMessage(rawMessage) {
    if (typeof rawMessage !== "string") {
        throw new Error("Please provide a valid message.");
    }

    const trimmed = rawMessage.trim();
    if (!trimmed) {
        throw new Error("Please enter or paste a message to analyze.");
    }

    if (trimmed.length > 10000) {
        throw new Error("Message is too long (maximum 10,000 characters).");
    }

    const lower = trimmed.toLowerCase();
    const indicators = [];
    let score = 0;

    for (const rule of MESSAGE_RULES) {
        const matched = rule.phrases.filter((phrase) => lower.includes(phrase));
        if (matched.length > 0) {
            // Add extra weight when multiple distinct phrases from the same scam category appear
            const bonus = matched.length > 1 ? Math.min(15, (matched.length - 1) * 5) : 0;
            const points = rule.points + bonus;
            score += points;

            indicators.push({
                severity: rule.severity,
                title: rule.category,
                detail: `${rule.explanation} Matched terms: ${matched.slice(0, 4).map((m) => `"${m}"`).join(", ")}.`,
                points
            });
        }
    }

    // Excessive punctuation / shouting check
    const exclamationRuns = (trimmed.match(/!{3,}/g) || []).length;
    const upperWords = trimmed.split(/\s+/).filter((w) => w.length >= 4 && /^[A-Z]+$/.test(w)).length;
    if (exclamationRuns > 0 || upperWords >= 4) {
        score += 10;
        indicators.push({
            severity: "low",
            title: "High-Pressure Formatting",
            detail: "Contains repeated exclamation marks or excessive all-caps words often used to create panic.",
            points: 10
        });
    }

    // Analyze embedded URLs inside the message
    const extractedUrls = extractUrlsFromText(trimmed);
    const scannedLinks = [];
    let highestLinkScore = 0;

    for (const link of extractedUrls) {
        try {
            const urlReport = analyzeUrl(link);
            scannedLinks.push({
                url: link,
                riskLevel: urlReport.riskLevel,
                verdict: urlReport.verdict,
                score: urlReport.score
            });
            if (urlReport.score > highestLinkScore) {
                highestLinkScore = urlReport.score;
            }
        } catch {
            // Skip malformed tokens that cannot be parsed as URLs
        }
    }

    if (scannedLinks.length > 0) {
        const hasRiskyLink = scannedLinks.some((l) => l.riskLevel !== "safe");
        if (hasRiskyLink) {
            const linkPoints = Math.max(20, Math.round(highestLinkScore * 0.65));
            score += linkPoints;
            indicators.push({
                severity: highestLinkScore >= 60 ? "high" : "medium",
                title: "Suspicious or Dangerous Embedded Link(s)",
                detail: `Detected ${scannedLinks.length} link(s) inside the message with elevated risk (top link score: ${highestLinkScore}/100).`,
                points: linkPoints
            });
        } else {
            score += 5;
            indicators.push({
                severity: "low",
                title: "Contains External Link(s)",
                detail: `Found ${scannedLinks.length} link(s) in this message. Always confirm the sender before opening links.`,
                points: 5
            });
        }
    }

    const classification = classifyRisk(score);

    let summary;
    let recommendations;

    if (classification.riskLevel === "dangerous") {
        summary = "Strong scam, phishing, or extortion indicators were detected in this message.";
        recommendations = [
            "Do not reply, send money, share OTPs/PINs, or click any links in this message.",
            "Block the sender and verify independently via the organization's official app or helpline.",
            "If you experienced financial fraud in India, call 1930 or report at cybercrime.gov.in."
        ];
    } else if (classification.riskLevel === "suspicious") {
        summary = "This message contains warning signs commonly seen in phishing or social-engineering attempts.";
        recommendations = [
            "Verify the sender's identity using an independent, trusted contact number.",
            "Do not open embedded links or download attachments without verification.",
            "Never share confidential codes or personal documents over chat or SMS."
        ];
    } else {
        summary = "No common scam keywords or risky links were detected, but automated checks cannot guarantee safety.";
        recommendations = [
            "Remain cautious of unexpected requests for money, favors, or personal info.",
            "Verify the sender even when a message appears polite or ordinary."
        ];
    }

    return {
        ...classification,
        indicators,
        scannedLinks,
        summary,
        recommendations,
        disclaimer: SAFETY_DISCLAIMER
    };
}

module.exports = {
    analyzeUrl,
    analyzeMessage,
    SAFETY_DISCLAIMER
};
