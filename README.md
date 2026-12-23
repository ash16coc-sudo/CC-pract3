# S3 User Vault Dashboard (React + Express + AWS S3)

Full-stack dashboard to create isolated S3 user folders (`users/<userId>/`), upload files via pre-signed PUT URLs, and generate temporary pre-signed GET URLs (default 30 seconds) with a live expiration countdown, copy button, and preview/download mode.

## Quick Start

1. Add your AWS credentials, region, and bucket name in `server/.env`.
2. Configure S3 bucket CORS to allow `http://localhost:5173`.
3. Start the backend:
   ```bash
   cd server
   npm install
   npm start
   ```
4. Start the React dashboard in a second terminal:
   ```bash
   cd client
   npm install
   npm run dev
   ```
5. Open `http://localhost:5173`.
"# CC-pract3" 
"# CC-pract3" 
