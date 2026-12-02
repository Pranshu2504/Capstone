# Sign-in setup (Supabase)

The app supports email + password with a **6-digit code emailed for
verification**, **Sign in with Google**, and **password reset by code**. The code
is ready; these switches live in the Supabase dashboard of project
`oentempxgyqksveskvle` and need its owner. Do them **after** the app update is
deployed (the new app works with either setting; the old one did not).

## 1. Turn on email verification

Authentication → **Sign In / Providers** → **Email**
- **Confirm email**: on
- Email OTP length: **6**

## 2. Put the code in the emails

Authentication → **Emails** → **Templates**

**Confirm signup**: subject `Your ZORA code`, body:

```html
<h2>Welcome to ZORA</h2>
<p>Your verification code is:</p>
<p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
<p>It expires in 1 hour. If you didn't sign up, ignore this email.</p>
```

**Reset password**: subject `Reset your ZORA password`, same body with
"Your password reset code is:".

## 3. Send email through your own SMTP (required)

Supabase's built-in sender only delivers to members of the project's team and
only a few emails an hour, so real users would never get their code.

Authentication → **Emails** → **SMTP Settings** → enable custom SMTP. A Gmail
account works for a project like this:
- Host `smtp.gmail.com`, port `465`, username = the Gmail address
- Password = a Google **App Password** (Google Account → Security → 2-Step
  Verification on → App passwords)
- Sender email = the same Gmail address, sender name `ZORA`

Then Authentication → **Rate Limits** → raise "emails sent per hour" (e.g. 30).

## 4. Sign in with Google

1. Google Cloud Console → **APIs & Services** → **OAuth consent screen**:
   External, app name ZORA, your email as support contact. Add yourselves as
   test users, or publish the app.
2. **Credentials** → Create credentials → **OAuth client ID** → *Web application*
   - Authorized JavaScript origins: `https://capstone-blush-iota.vercel.app`
   - Authorized redirect URIs: `https://oentempxgyqksveskvle.supabase.co/auth/v1/callback`
3. Copy the Client ID and Client secret into Supabase → Authentication →
   **Sign In / Providers** → **Google** → enable.

## 5. Allowed return addresses

Authentication → **URL Configuration**
- Site URL: `https://capstone-blush-iota.vercel.app`
- Redirect URLs: `https://capstone-blush-iota.vercel.app/**`,
  `http://localhost:5173/**`, `zora://auth-callback`

## Check it

`GET https://oentempxgyqksveskvle.supabase.co/auth/v1/settings` with header
`apikey: <publishable key>` should show `"google": true` and
`"mailer_autoconfirm": false`.

## Not included: SMS codes to a phone number

Texting a code needs a paid SMS provider (Twilio, MessageBird, Vonage) connected
under Authentication → Sign In / Providers → Phone. The app would also need a
phone field. Email codes cover verification without that cost.
