import { showError } from "../shared/errors.js";
import { showEmailVerification } from "../verify-email.js?v=errors";
import { setupPasswordToggles } from "../shared/auth-controls.js";

(() => {
  const dashboardUrl = "/dashboard";
  const url = new URL(window.location.href);
  const googleResult = url.searchParams.get("google");

  if (!googleResult && localStorage.getItem("id_token")) {
    window.location.replace(dashboardUrl);
    return;
  }

  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const firstNameInput = document.getElementById("first-name");
  const lastNameInput = document.getElementById("last-name");
  const nameField = document.getElementById("signup-name-field");
  const heading = document.getElementById("auth-heading");
  const subtitle = document.getElementById("auth-subtitle");
  const forgotPasswordLink = document.getElementById("forgot-password-link");
  const status = document.getElementById("auth-status");
  const signInButton = document.getElementById("signin");
  const signupButton = document.getElementById('create-account');
  const authForm = document.getElementById("auth-form");
  const footerPrompt = document.getElementById('auth-footer-prompt');
  let signupMode = false;
  let googleLinkToken = null;
  setupPasswordToggles(authForm);

  function saveSession(data) {
    localStorage.setItem("id_email", data.email);
    localStorage.setItem("id_token", data.token);
    if (data.first_name) localStorage.setItem("id_name", data.first_name);
    else localStorage.removeItem("id_name");
  }

  function finishSignIn(data) {
    saveSession(data);
    window.location.replace(dashboardUrl);
  }

  function setSignupMode(enabled) {
    signupMode = enabled;
    nameField.hidden = !enabled;
    heading.textContent = enabled ? 'Create your account' : 'Welcome';
    subtitle.textContent = enabled
      ? 'Tell us what to call you, then start writing.'
      : 'Write, reflect, rediscover.';
    signInButton.textContent = enabled ? 'Create account' : 'Signin';
    signupButton.textContent = enabled ? 'Signin' : 'Sign up';
    forgotPasswordLink.hidden = enabled;
    status.textContent = '';

    if (enabled) firstNameInput.focus();
    else emailInput.focus();
    footerPrompt.textContent = enabled
      ? 'Already have an account?'
      : "Don't have an account?";
  }

  async function authenticate(action) {
    if (signInButton.disabled) return;
    const credentials = { email: emailInput.value.trim(), password: passwordInput.value };
    if (googleLinkToken) credentials.google_link_token = googleLinkToken;
    if (action === "signup") {
      const firstName = firstNameInput.value.trim();
      const lastName = lastNameInput.value.trim();
      if (!firstName || !lastName) {
        showError("Enter your first and last name.", status);
        (!firstName ? firstNameInput : lastNameInput).focus();
        return;
      }
      credentials.first_name = firstName;
      credentials.last_name = lastName;
    }
    signInButton.disabled = true;
    status.textContent = action === "signup" ? "Creating account…" : "Signing in…";

    try {
      const response = await fetch(`/api/auth/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials)
      });
      const data = await response.json();
      const needsVerification = response.ok && data.verification_required;
      const unverifiedSignin = action === "signin" && response.status === 403
        && data.detail === "Email verification required";
      if (needsVerification || unverifiedSignin) {
        passwordInput.value = "";
        await showEmailVerification(credentials, needsVerification, finishSignIn);
        return;
      }
      if (!response.ok) {
        const detail = Array.isArray(data.detail)
          ? data.detail.map(error => error.msg).join(" ")
          : data.detail;
        throw new Error(detail || JSON.stringify(data));
      }

      finishSignIn(data);
    } catch (error) {
      credentials.password = "";
      showError(error.message, status);
    } finally {
      signInButton.disabled = false;
    }
  }

  async function completeGoogleSignIn() {
    status.textContent = "Completing Google signin…";
    try {
      const response = await fetch("/api/auth/google/complete", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not complete Google signin.");
      if (data.google_link_token) {
        googleLinkToken = data.google_link_token;
        setSignupMode(false);
        emailInput.value = data.email;
        emailInput.readOnly = true;
        signupButton.hidden = true;
        forgotPasswordLink.hidden = true;
        heading.textContent = "Link your Google account";
        subtitle.textContent = "Enter your existing password, then verify your email to link Google.";
        signInButton.textContent = "Continue";
        passwordInput.focus();
        return;
      }
      finishSignIn(data);
    } catch (error) {
      showError(error.message, status);
    }
  }

  document.getElementById("google-signin").addEventListener("click", () => {
    window.location.assign("/api/auth/google/signin");
  });
  authForm.addEventListener("submit", (event) => {
    event.preventDefault();
    authenticate(signupMode ? "signup" : "signin");
  });
  signupButton.addEventListener('click', (event) => {
    event.preventDefault();

    if (signInButton.disabled) return;

    setSignupMode(!signupMode);
  });
  if (googleResult) {
    url.searchParams.delete("google");
    window.history.replaceState(null, "", url);
    if (googleResult === "complete") {
      completeGoogleSignIn();
    } else if (googleResult === "invite_only") {
      showError("IntelliDiary is currently invite-only. Please use an invited email address.", status);
    } else if (googleResult === "email_in_use") {
      showError("An account already uses this email address. Signin with your password.", status);
    } else if (googleResult === "unverified_email") {
      showError("Google did not return a verified email address.", status);
    } else if (googleResult === "unavailable") {
      showError("Google signin is temporarily unavailable. Try again.", status);
    } else {
      showError("Google signin did not complete. Try again.", status);
    }
  }
})();
