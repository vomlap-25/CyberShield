/**
 * CyberShield Shared Frontend Utilities
 * Handles auth verification, responsive sidebar navigation, logout, and rendering helpers.
 */

window.CyberShield = (function () {
    function escapeHtml(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function riskBadgeHtml(riskLevel) {
        const level = (riskLevel || "safe").toLowerCase();
        if (level === "dangerous") {
            return '<span class="badge badge-dangerous">Dangerous</span>';
        }
        if (level === "suspicious") {
            return '<span class="badge badge-suspicious">Suspicious</span>';
        }
        return '<span class="badge badge-safe">Safe</span>';
    }

    function formatTimestamp(isoString) {
        if (!isoString) return "";
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) return "";
        return date.toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    function initAppShell() {
        const sidebar = document.getElementById("sidebar");
        const backdrop = document.getElementById("sidebarBackdrop");
        const menuBtn = document.getElementById("mobileMenuBtn");

        function closeDrawer() {
            if (sidebar) sidebar.classList.remove("open");
            if (backdrop) backdrop.classList.remove("open");
        }

        if (menuBtn && sidebar) {
            menuBtn.addEventListener("click", function () {
                const isOpen = sidebar.classList.toggle("open");
                if (backdrop) backdrop.classList.toggle("open", isOpen);
            });
        }

        if (backdrop) {
            backdrop.addEventListener("click", closeDrawer);
        }

        const logoutBtn = document.getElementById("logoutBtn");
        if (logoutBtn) {
            logoutBtn.addEventListener("click", async function () {
                logoutBtn.disabled = true;
                logoutBtn.textContent = "Signing out...";
                try {
                    await fetch("/logout", {
                        method: "POST",
                        credentials: "same-origin"
                    });
                } finally {
                    window.location.href = "login.html?loggedOut=1";
                }
            });
        }
    }

    async function ensureAuthenticated() {
        try {
            const response = await fetch("/me", {
                credentials: "same-origin",
                cache: "no-store"
            });
            if (!response.ok) {
                window.location.href = "login.html";
                return null;
            }
            const user = await response.json();
            const sidebarName = document.getElementById("sidebarUserName");
            const sidebarEmail = document.getElementById("sidebarUserEmail");
            if (sidebarName) sidebarName.textContent = user.name || "User";
            if (sidebarEmail) sidebarEmail.textContent = user.email || "";
            return user;
        } catch {
            window.location.href = "login.html";
            return null;
        }
    }

    function renderScanResult(container, data) {
        const level = (data.riskLevel || "safe").toLowerCase();
        const score = Number.isFinite(Number(data.score)) ? Number(data.score) : 0;

        let verdictLabel = "Safe — No Automated Threats Detected";
        if (level === "dangerous") {
            verdictLabel = "Dangerous — High Risk Detected";
        } else if (level === "suspicious") {
            verdictLabel = "Suspicious — Caution Advised";
        }

        const indicators = Array.isArray(data.indicators) ? data.indicators : [];
        const indicatorsHtml = indicators.length > 0
            ? indicators.map(function (ind) {
                const sev = (ind.severity || "low").toLowerCase();
                const badgeClass = sev === "high"
                    ? "badge-dangerous"
                    : sev === "medium"
                        ? "badge-suspicious"
                        : "badge-orange";
                return (
                    '<div class="indicator-item">' +
                        '<div class="indicator-item-head">' +
                            "<strong>" + escapeHtml(ind.title) + "</strong>" +
                            '<span class="badge ' + badgeClass + '">' + escapeHtml(sev.toUpperCase()) + " (+" + escapeHtml(ind.points) + ")</span>" +
                        "</div>" +
                        "<p>" + escapeHtml(ind.detail) + "</p>" +
                    "</div>"
                );
            }).join("")
            : '<div class="indicator-item"><div class="indicator-item-head"><strong>No Known Threat Patterns Matched</strong><span class="badge badge-safe">0 FLAGS</span></div><p>No suspicious patterns from our heuristic ruleset were triggered in this input.</p></div>';

        const scannedLinks = Array.isArray(data.scannedLinks) ? data.scannedLinks : [];
        const linksSectionHtml = scannedLinks.length > 0
            ? '<h3 style="color: var(--text-white); font-size: 1rem; margin-bottom: 10px;">Embedded Links Checked (' + scannedLinks.length + ")</h3>" +
              '<div class="indicator-list">' +
              scannedLinks.map(function (link) {
                  return (
                      '<div class="indicator-item">' +
                          '<div class="indicator-item-head">' +
                              '<strong style="font-family: monospace; font-size: 0.85rem; word-break: break-all;">' + escapeHtml(link.url) + "</strong>" +
                              riskBadgeHtml(link.riskLevel) +
                          "</div>" +
                          "<p>Link Risk Score: " + escapeHtml(link.score) + "/100</p>" +
                      "</div>"
                  );
              }).join("") +
              "</div>"
            : "";

        const recs = Array.isArray(data.recommendations) ? data.recommendations : [];
        const recsHtml = recs.length > 0
            ? '<h3 style="color: var(--text-white); font-size: 1rem; margin-bottom: 10px;">Recommended Next Steps</h3>' +
              '<ul class="recommendation-list">' +
              recs.map(function (r) { return "<li>" + escapeHtml(r) + "</li>"; }).join("") +
              "</ul>"
            : "";

        container.innerHTML =
            '<div class="result-card ' + escapeHtml(level) + '">' +
                '<div class="result-header">' +
                    "<div>" +
                        riskBadgeHtml(level) +
                        '<h2 class="result-verdict" style="margin-top: 10px;">' + escapeHtml(verdictLabel) + "</h2>" +
                    "</div>" +
                    '<div class="result-score-box">' +
                        '<div style="font-size: 0.78rem; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.08em;">Risk Score</div>' +
                        '<div class="result-score-num ' + escapeHtml(level) + '">' + escapeHtml(score) + ' <span style="font-size: 1rem; color: var(--text-dim);">/ 100</span></div>' +
                    "</div>" +
                "</div>" +
                '<div class="score-bar-track"><div class="score-bar-fill ' + escapeHtml(level) + '" style="width: ' + Math.max(4, score) + '%;"></div></div>' +
                '<p class="result-summary">' + escapeHtml(data.summary || "") + "</p>" +
                '<h3 style="color: var(--text-white); font-size: 1rem; margin-bottom: 10px;">Detected Indicators</h3>' +
                '<div class="indicator-list">' + indicatorsHtml + "</div>" +
                linksSectionHtml +
                recsHtml +
                '<div class="disclaimer-box"><strong>Safety Disclaimer:</strong> ' +
                    escapeHtml(data.disclaimer || "Automated scanning cannot guarantee that any website or message is completely safe.") +
                "</div>" +
            "</div>";
    }

    async function loadRecentScans(tableBodyId, emptyBoxId, typeFilter, limit) {
        const tbody = document.getElementById(tableBodyId);
        const emptyBox = document.getElementById(emptyBoxId);
        if (!tbody) return;

        try {
            const params = new URLSearchParams();
            if (typeFilter) params.set("type", typeFilter);
            if (limit) params.set("limit", String(limit));

            const res = await fetch("/api/scans?" + params.toString(), {
                credentials: "same-origin",
                cache: "no-store"
            });

            if (res.status === 401) {
                window.location.href = "login.html";
                return;
            }

            if (!res.ok) throw new Error("Failed to fetch scans");
            const payload = await res.json();
            const scans = Array.isArray(payload.scans) ? payload.scans : [];

            if (scans.length === 0) {
                tbody.innerHTML = "";
                if (emptyBox) emptyBox.style.display = "block";
                return;
            }

            if (emptyBox) emptyBox.style.display = "none";
            tbody.innerHTML = scans.map(function (scan) {
                return (
                    "<tr>" +
                        '<td><span class="badge badge-type">' + escapeHtml(scan.scan_type) + "</span></td>" +
                        '<td class="scan-target-cell">' + escapeHtml(scan.target_preview) + "</td>" +
                        "<td>" + riskBadgeHtml(scan.risk_level) + "</td>" +
                        '<td style="font-family: monospace; font-weight: 700;">' + escapeHtml(scan.risk_score) + "/100</td>" +
                        '<td style="color: var(--text-dim); font-size: 0.84rem;">' + escapeHtml(formatTimestamp(scan.created_at)) + "</td>" +
                    "</tr>"
                );
            }).join("");
        } catch (error) {
            console.error("Recent scans error:", error);
        }
    }

    return {
        escapeHtml,
        riskBadgeHtml,
        formatTimestamp,
        initAppShell,
        ensureAuthenticated,
        renderScanResult,
        loadRecentScans
    };
})();
