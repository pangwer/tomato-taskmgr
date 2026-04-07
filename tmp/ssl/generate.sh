#!/bin/bash
# Generate self-signed SSL certificate for development
# For production, use Let's Encrypt or valid certificates

set -e

SSL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Generating self-signed SSL certificate..."

openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
    -keyout "$SSL_DIR/server.key" \
    -out "$SSL_DIR/server.crt" \
    -subj "/C=CN/ST=Beijing/L=Beijing/O=TomatoCloud/OU=Dev/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,DNS:*.localhost,IP:127.0.0.1"

echo "Certificate generated successfully!"
echo "  Key: $SSL_DIR/server.key"
echo "  Cert: $SSL_DIR/server.crt"
echo ""
echo "⚠️  Note: This is a self-signed certificate for development only."
echo "   For production, use Let's Encrypt or valid certificates."
