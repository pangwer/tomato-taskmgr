FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy source files
COPY . .

# Build static files (if needed, for SPA)
# For this project, we serve static HTML directly

FROM nginx:alpine

# Copy custom nginx configuration
COPY --from=0 /app /usr/share/nginx/html

# For static HTML files, just copy them
COPY . /usr/share/nginx/html/

EXPOSE 80 443

# For HTTP only
CMD ["nginx", "-g", "daemon off;"]
