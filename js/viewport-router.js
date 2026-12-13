/**
 * Automatic mobile/desktop detection and routing across file://, localhost, and GitHub Pages.
 */
(function (global) {
  "use strict";

  var OVERRIDE_KEY = "lanna_view_override";
  var MOBILE_BREAKPOINT = 820;

  function getOverride() {
    try {
      var params = new URLSearchParams(global.location.search || "");
      var q = params.get("view");
      if (q === "auto") {
        global.sessionStorage.removeItem(OVERRIDE_KEY);
        return null;
      }
      if (q === "mobile" || q === "desktop") {
        global.sessionStorage.setItem(OVERRIDE_KEY, q);
        return q;
      }
      return global.sessionStorage.getItem(OVERRIDE_KEY);
    } catch (_err) {
      return null;
    }
  }

  function isMobileEnvironment() {
    var ua = navigator.userAgent || "";
    var mobileUa = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua);
    var touchTablet = navigator.maxTouchPoints > 1 && global.innerWidth < 1024;
    return mobileUa || touchTablet || global.innerWidth <= MOBILE_BREAKPOINT;
  }

  function swapTo(targetFile) {
    var target = new URL(
      targetFile + (global.location.search || "") + (global.location.hash || ""),
      global.location.href
    );
    if (target.href !== global.location.href) {
      global.location.replace(target.href);
    }
  }

  function evaluateRoute() {
    var override = getOverride();
    var onMobilePage = /\/mobile\.html$/i.test(global.location.pathname || "");
    var shouldBeMobile =
      override === "mobile"
        ? true
        : override === "desktop"
        ? false
        : isMobileEnvironment();

    if (shouldBeMobile && !onMobilePage) {
      swapTo("mobile.html");
      return true;
    }
    if (!shouldBeMobile && onMobilePage) {
      swapTo("index.html");
      return true;
    }
    return false;
  }

  // Run immediately in <head> before rendering body
  if (evaluateRoute()) return;

  // Auto-swap on viewport resize across breakpoint when no manual override is active
  var resizeTimer = null;
  global.addEventListener("resize", function () {
    var override = getOverride();
    if (override === "mobile" || override === "desktop") return;
    if (resizeTimer) global.clearTimeout(resizeTimer);
    resizeTimer = global.setTimeout(evaluateRoute, 220);
  });
})(window);
