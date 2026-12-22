<!--
This comment is used to simplify checking local copies of the file. Bump this
number every time a significant change is made to this file.

AdGuard-Project-Version: 1
-->

# Security Policy

## Scope

AdGuard Assistant is a browser userscript and embeddable module that manages
filtering from the current page, including element blocking, filtering
controls, page reporting, and site security information.

We assume the user controls the browser and the software running AdGuard
Assistant. User-chosen settings and rules are trusted; page content, scripts,
and site data are untrusted inputs.

We design against a page author or script controlling the page, able to
supply DOM, attributes, URLs, storage, and synthetic events.

The closer a report matches this threat model, the faster we act on it. See
[How we triage reports](#how-we-triage-reports).

## Reporting vulnerabilities

Please report vulnerabilities through [GitHub Security Advisories][advisories].

> [!IMPORTANT]
> Please don’t open public issues for security vulnerabilities.

Please attach a minimal reproduction: a short HTML page, a JavaScript snippet,
or the generated filter rule with steps to produce it. Tell us what the
attacker controls and what they need.

### Email

You can also send a copy of your report by email to <security@adguard.com>. To
make sure that your report reaches us, please:

1. Include the words “AdGuard Assistant” and “vulnerability” in the
   subject line as well as a short description of the vulnerability. For
   example:

   > AdGuard Assistant vulnerability: crafted page affects the blocking rule

1. Make sure that the message body contains a clear description of the
   vulnerability.

1. Keep the report short: describe the problem and how to reproduce it.

If we have not replied within 7 days, send a follow-up to <security@adguard.com>
with the word “vulnerability” in the subject line.

> [!TIP]
> See also AdGuard’s [Responsible Disclosure Program (PDF)][rdp].

[advisories]: https://github.com/AdguardTeam/AdguardAssistant/security/advisories/new
[rdp]:        https://agrd.io/rdp

## How we triage reports

We read every report and reply to each one that describes a concrete,
reproducible problem. If the report matches the threat model above, we aim for
a fix in a regular release and credit you in the advisory.

If a similar report has already been submitted, we will inform you about that.

Some reports only make sense with an attacker who already controls the browser,
the host, or the software that runs AdGuard Assistant, or who can modify the
assistant before it runs. For such reports, we may not publish an advisory. If
you are not sure where your report falls, write to <security@adguard.com> and
describe the issue.
