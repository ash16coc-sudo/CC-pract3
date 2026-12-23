import { useEffect, useState } from "react";
import styles from "./App.module.css";

const API_BASE = "http://localhost:5000/api";

export default function App() {
  const [users, setUsers] = useState([]);
  const [newUserId, setNewUserId] = useState("");
  const [activeUser, setActiveUser] = useState("");
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);

  // Pre-signed URL dashboard controls
  const [selectedUrlFile, setSelectedUrlFile] = useState("");
  const [expirySeconds, setExpirySeconds] = useState(30);
  const [linkMode, setLinkMode] = useState("preview");
  const [presignedData, setPresignedData] = useState(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [copied, setCopied] = useState(false);

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ message: "", isError: false });

  const loadUsers = async (selectUser = null) => {
    try {
      const res = await fetch(`${API_BASE}/users`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load users");

      setUsers(data.users);
      if (selectUser) {
        setActiveUser(selectUser);
      } else if (!activeUser && data.users.length > 0) {
        setActiveUser(data.users[0]);
      }
    } catch (err) {
      setStatus({ message: err.message, isError: true });
    }
  };

  const loadUserFiles = async (userId) => {
    if (!userId) return;
    try {
      const res = await fetch(`${API_BASE}/users/${encodeURIComponent(userId)}/files`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load files");

      setFiles(data.files);
      setSelectedUrlFile((prev) =>
        data.files.some((f) => f.name === prev) ? prev : data.files[0]?.name || ""
      );
    } catch (err) {
      setStatus({ message: err.message, isError: true });
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  useEffect(() => {
    if (activeUser) {
      setPresignedData(null);
      setCopied(false);
      loadUserFiles(activeUser);
    }
  }, [activeUser]);

  // Live countdown timer for the generated pre-signed URL
  useEffect(() => {
    if (!presignedData) {
      setRemainingSec(0);
      return;
    }

    const updateCountdown = () => {
      const secs = Math.max(0, Math.ceil((presignedData.expiresAt - Date.now()) / 1000));
      setRemainingSec(secs);
    };

    updateCountdown();
    const timer = setInterval(updateCountdown, 500);
    return () => clearInterval(timer);
  }, [presignedData]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUserId.trim()) return;

    setLoading(true);
    setStatus({ message: "", isError: false });
    try {
      const res = await fetch(`${API_BASE}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: newUserId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create user folder");

      setNewUserId("");
      setStatus({
        message: `Created user "${data.userId}" and S3 folder "${data.folderKey}".`,
        isError: false,
      });
      await loadUsers(data.userId);
    } catch (err) {
      setStatus({ message: err.message, isError: true });
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!activeUser || !selectedFile) return;

    setLoading(true);
    setStatus({ message: "Requesting pre-signed upload URL...", isError: false });

    try {
      const contentType = selectedFile.type || "application/octet-stream";

      const urlRes = await fetch(
        `${API_BASE}/users/${encodeURIComponent(activeUser)}/upload-url`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: selectedFile.name,
            contentType,
          }),
        }
      );
      const urlData = await urlRes.json();
      if (!urlRes.ok) throw new Error(urlData.error || "Failed to get upload URL");

      setStatus({ message: `Uploading to ${urlData.key}...`, isError: false });
      const uploadRes = await fetch(urlData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: selectedFile,
      });

      if (!uploadRes.ok) {
        throw new Error(`S3 upload failed with status ${uploadRes.status}`);
      }

      const uploadedName = selectedFile.name;
      setSelectedFile(null);
      e.target.reset();
      setSelectedUrlFile(uploadedName);
      setStatus({
        message: `Uploaded "${uploadedName}" to ${urlData.key}.`,
        isError: false,
      });
      await loadUserFiles(activeUser);
    } catch (err) {
      setStatus({ message: err.message, isError: true });
    } finally {
      setLoading(false);
    }
  };

  const handleCreatePresignedUrl = async (targetFileName = selectedUrlFile) => {
    if (!activeUser || !targetFileName) return;

    setLoading(true);
    setCopied(false);
    setSelectedUrlFile(targetFileName);
    setStatus({
      message: `Creating ${expirySeconds}s pre-signed URL for "${targetFileName}"...`,
      isError: false,
    });

    try {
      const params = new URLSearchParams({
        file: targetFileName,
        expiresIn: String(expirySeconds),
        mode: linkMode,
      });

      const res = await fetch(
        `${API_BASE}/users/${encodeURIComponent(activeUser)}/download-url?${params.toString()}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create pre-signed URL");

      setPresignedData({
        url: data.downloadUrl,
        fileName: data.fileName,
        key: data.key,
        mode: data.mode,
        expiresInSeconds: data.expiresInSeconds,
        expiresAt: Date.now() + data.expiresInSeconds * 1000,
      });

      setStatus({
        message: `Created ${data.expiresInSeconds}-second pre-signed URL for "${data.fileName}".`,
        isError: false,
      });
    } catch (err) {
      setStatus({ message: err.message, isError: true });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!presignedData?.url) return;
    try {
      await navigator.clipboard.writeText(presignedData.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus({
        message: "Could not copy automatically. Select and copy the URL box.",
        isError: true,
      });
    }
  };

  const isExpired = presignedData && remainingSec === 0;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1>S3 User Folder Dashboard</h1>
        <p>Create isolated S3 user folders, upload files, and generate temporary pre-signed URLs.</p>
      </div>

      {status.message && (
        <div className={`${styles.status} ${status.isError ? styles.error : ""}`}>
          {status.message}
        </div>
      )}

      {/* 1. Create User & S3 Folder */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>1. Create User & S3 Folder</h2>
        <form className={styles.row} onSubmit={handleCreateUser}>
          <input
            className={styles.input}
            type="text"
            placeholder="Enter username (e.g., rahul or user-101)"
            value={newUserId}
            onChange={(e) => setNewUserId(e.target.value)}
            disabled={loading}
          />
          <button className={styles.button} type="submit" disabled={loading || !newUserId.trim()}>
            Create User Folder
          </button>
        </form>
      </div>

      {/* 2. Select Active User */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>2. Select User Folder</h2>
        {users.length === 0 ? (
          <p style={{ color: "#94a3b8", margin: 0 }}>No user folders in S3 yet. Create one above.</p>
        ) : (
          <div className={styles.userList}>
            {users.map((user) => (
              <button
                key={user}
                type="button"
                onClick={() => setActiveUser(user)}
                className={`${styles.userChip} ${
                  activeUser === user ? styles.userChipActive : ""
                }`}
              >
                {user}/
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3. Upload & List Active User's Files */}
      {activeUser && (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>3. Files for "{activeUser}"</h2>
          <div className={styles.prefixBadge}>S3 Prefix: users/{activeUser}/</div>

          <form className={styles.row} onSubmit={handleUpload}>
            <input
              className={styles.input}
              type="file"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              disabled={loading}
            />
            <button
              className={styles.button}
              type="submit"
              disabled={loading || !selectedFile}
            >
              Upload to User Folder
            </button>
          </form>

          {files.length === 0 ? (
            <p style={{ color: "#94a3b8", marginTop: "1rem", marginBottom: 0 }}>
              This user's S3 folder is currently empty.
            </p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Size</th>
                  <th>Last Modified</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {files.map((file) => (
                  <tr key={file.key}>
                    <td>{file.name}</td>
                    <td>{(file.size / 1024).toFixed(1)} KB</td>
                    <td>{new Date(file.lastModified).toLocaleString()}</td>
                    <td>
                      <button
                        type="button"
                        className={styles.button}
                        onClick={() => handleCreatePresignedUrl(file.name)}
                        disabled={loading}
                      >
                        Create Pre-Signed URL
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* 4. Pre-Signed URL Generator Card on Dashboard */}
      {activeUser && (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>4. Create Pre-Signed URL</h2>

          {files.length === 0 ? (
            <p style={{ color: "#94a3b8", margin: 0 }}>
              Upload a file above to generate a temporary pre-signed URL.
            </p>
          ) : (
            <>
              <div className={styles.row}>
                <select
                  className={styles.select}
                  value={selectedUrlFile}
                  onChange={(e) => setSelectedUrlFile(e.target.value)}
                  disabled={loading}
                >
                  {files.map((file) => (
                    <option key={file.key} value={file.name}>
                      {file.name}
                    </option>
                  ))}
                </select>

                <select
                  className={`${styles.select} ${styles.selectCompact}`}
                  value={expirySeconds}
                  onChange={(e) => setExpirySeconds(Number(e.target.value))}
                  disabled={loading}
                >
                  <option value={30}>Expires in 30 sec</option>
                  <option value={60}>Expires in 1 min</option>
                  <option value={300}>Expires in 5 min</option>
                  <option value={900}>Expires in 15 min</option>
                </select>

                <select
                  className={`${styles.select} ${styles.selectCompact}`}
                  value={linkMode}
                  onChange={(e) => setLinkMode(e.target.value)}
                  disabled={loading}
                >
                  <option value="preview">Preview in browser</option>
                  <option value="download">Force download</option>
                </select>

                <button
                  type="button"
                  className={styles.button}
                  onClick={() => handleCreatePresignedUrl(selectedUrlFile)}
                  disabled={loading || !selectedUrlFile}
                >
                  Create URL
                </button>
              </div>

              {presignedData && (
                <div className={styles.urlBox}>
                  <div className={styles.urlHeader}>
                    <span className={styles.urlMeta}>
                      <strong>{presignedData.fileName}</strong> ({presignedData.mode})
                    </span>
                    <span
                      className={`${styles.timerBadge} ${
                        isExpired ? styles.timerExpired : ""
                      }`}
                    >
                      {isExpired ? "Expired" : `Expires in ${remainingSec}s`}
                    </span>
                  </div>

                  <input
                    className={styles.urlInput}
                    type="text"
                    readOnly
                    value={presignedData.url}
                    onFocus={(e) => e.target.select()}
                  />

                  <div className={styles.row}>
                    <button
                      type="button"
                      className={styles.button}
                      onClick={handleCopyUrl}
                      disabled={isExpired}
                    >
                      {copied ? "Copied!" : "Copy URL"}
                    </button>

                    <button
                      type="button"
                      className={`${styles.button} ${styles.buttonSecondary}`}
                      onClick={() => window.open(presignedData.url, "_blank", "noreferrer")}
                      disabled={isExpired}
                    >
                      Open Link
                    </button>

                    {isExpired && (
                      <button
                        type="button"
                        className={`${styles.button} ${styles.buttonSecondary}`}
                        onClick={() => handleCreatePresignedUrl(presignedData.fileName)}
                        disabled={loading}
                      >
                        Regenerate ({expirySeconds}s)
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
