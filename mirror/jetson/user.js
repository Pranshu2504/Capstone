// Firefox preferences for the ZORA mirror kiosk profile.
// start-mirror.sh copies this into the dedicated profile on every launch.

// Camera: grant getUserMedia without a prompt — nobody is at the kiosk to click "Allow".
// This applies to every site this profile opens, so the profile must only ever
// open the mirror page.
user_pref("media.navigator.permission.disabled", true);
// Don't pop the "camera in use" indicator window over the mirror.
user_pref("privacy.webrtc.legacyGlobalIndicator", false);
user_pref("privacy.webrtc.hideGlobalIndicator", true);

// Autoplay the try-on video (it is muted, but be explicit).
user_pref("media.autoplay.default", 0);
user_pref("media.autoplay.blocking_policy", 0);

// WebRTC must stay on (it is how Decart streams the try-on).
user_pref("media.peerconnection.enabled", true);

// No first-run pages, crash-restore prompts, update nags or default-browser checks.
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.sessionstore.max_resumed_crashes", 0);
user_pref("app.update.auto", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("full-screen-api.warning.timeout", 0);
