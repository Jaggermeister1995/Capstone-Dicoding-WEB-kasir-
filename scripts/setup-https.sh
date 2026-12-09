#!/bin/sh
set -eu

lan_ip="${1:-}"
if [ -z "$lan_ip" ]; then
  printf 'Pakai: npm run setup-https -- ALAMAT_IP_LAN\n' >&2
  exit 1
fi

mkdir -p certs
umask 077

if [ ! -f certs/lan-ca.key ] || [ ! -f certs/lan-ca.crt ]; then
  openssl genrsa -out certs/lan-ca.key 3072
  MSYS_NO_PATHCONV=1 openssl req -x509 -new -sha256 -key certs/lan-ca.key -days 3650 \
    -out certs/lan-ca.crt -subj '/CN=Web Kasir Local Development CA'
fi

openssl genrsa -out certs/server.key 2048
MSYS_NO_PATHCONV=1 openssl req -new -sha256 -key certs/server.key -out certs/server.csr \
  -subj '/CN=Web Kasir LAN Server'
cat > certs/server.ext <<EOF
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,IP:127.0.0.1,IP:$lan_ip
EOF
openssl x509 -req -sha256 -in certs/server.csr -CA certs/lan-ca.crt \
  -CAkey certs/lan-ca.key -CAcreateserial -days 825 \
  -extfile certs/server.ext -out certs/server.crt
rm certs/server.csr certs/server.ext certs/lan-ca.srl
chmod 600 certs/lan-ca.key certs/server.key

printf '\nSertifikat HTTPS dibuat untuk %s.\n' "$lan_ip"
printf 'Sertifikat CA untuk dipercaya di perangkat: certs/lan-ca.crt\n'
printf 'Jangan bagikan certs/lan-ca.key atau certs/server.key.\n'
