#!/usr/bin/env bash
# Masks secrets and personal data in text, stdin to stdout (readiness OPS-10).
# The diagnostic bundle (arcus-diag.sh) passes every log and setting through
# it. GNU sed only: no other tool is needed on the server.
#
# What goes, and what replaces it:
#   Authorization / Cookie / Set-Cookie header values   <masked>
#   values of settings named *PASSWORD*, *PASSWD*, *PWD*, *SECRET*, *TOKEN*,
#     *KEY*, *CREDENTIAL*, *SALT* (env, YAML and JSON forms)  <masked>
#   JSON web tokens                                       <jwt>
#   personal fields in JSON logs and syslog lines (login, email, name,
#     first/last name, caller, contact, phone, user, username, suser,
#     subject, to, from)                                  <masked>
#   email addresses                                       <email>
#   IPv4 addresses: the last two numbers                  a.b.x.x
#     (the rule runs twice: two addresses one separator apart share it)
#   IPv6 addresses                                        <ipv6>
#   international phone numbers (+...)                    <phone>
#   PEM private keys (the line that opens one)            <masked private key>
#
# Usage: arcus-mask.sh < in > out
set -euo pipefail

SECRET_KEYS='[A-Za-z0-9_.-]*(password|passwd|pwd|secret|token|key|credential|salt)[A-Za-z0-9_.-]*'
PERSONAL_KEYS='login|email|e_mail|name|first_?name|last_?name|full_?name|caller|caller_name|contact|contact_name|phone|mobile_phone|user|username|user_name|suser|subject|to|from|reply_?to'

exec sed -E \
    -e 's/((proxy-)?authorization|cookie|set-cookie)("?[[:space:]]*[:=][[:space:]]*"?)[^"]*/\1\3<masked>/Ig' \
    -e "s/^([[:space:]]*(export[[:space:]]+)?${SECRET_KEYS})=.*/\\1=<masked>/I" \
    -e "s/^([[:space:]]*-?[[:space:]]*${SECRET_KEYS}):[[:space:]]+[^[:space:]].*/\\1: <masked>/I" \
    -e "s/\"(${SECRET_KEYS})\"[[:space:]]*:[[:space:]]*(\"([^\"\\\\]|\\\\.)*\"|[^,}[:space:]]+)/\"\\1\":\"<masked>\"/Ig" \
    -e "s/\"(${SECRET_KEYS})=[^\"]*\"/\"\\1=<masked>\"/Ig" \
    -e "s/(^|[^A-Za-z0-9_.-])(${SECRET_KEYS})=[^<[:space:]&,;\"']+/\\1\\2=<masked>/Ig" \
    -e 's/-----BEGIN [A-Z ]*PRIVATE KEY-----.*/<masked private key>/' \
    -e 's/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/<jwt>/g' \
    -e "s/\"(${PERSONAL_KEYS})\"[[:space:]]*:[[:space:]]*\"([^\"\\\\]|\\\\.)*\"/\"\\1\":\"<masked>\"/Ig" \
    -e "s/(^|[[:space:][])(${PERSONAL_KEYS})=\"([^\"\\\\]|\\\\.)*\"/\\1\\2=\"<masked>\"/Ig" \
    -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/<email>/g' \
    -e 's/(^|[^0-9.])([0-9]{1,3})\.([0-9]{1,3})\.[0-9]{1,3}\.[0-9]{1,3}($|[^0-9.])/\1\2.\3.x.x\4/g' \
    -e 's/(^|[^0-9.])([0-9]{1,3})\.([0-9]{1,3})\.[0-9]{1,3}\.[0-9]{1,3}($|[^0-9.])/\1\2.\3.x.x\4/g' \
    -e 's/(^|[^0-9A-Za-z:])([0-9A-Fa-f]{1,4}:){4,7}[0-9A-Fa-f]{1,4}($|[^0-9A-Za-z:])/\1<ipv6>\3/g' \
    -e 's/(^|[^0-9A-Za-z:])[0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4})*::([0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4})*)?($|[^0-9A-Za-z:])/\1<ipv6>\5/g' \
    -e 's/\+[0-9][0-9 ().-]{7,}[0-9]/<phone>/g'
