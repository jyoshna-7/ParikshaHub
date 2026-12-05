
import { useState } from "react";

const styles = `
* { box-sizing: border-box; }
:root {
  font-family: 'Segoe UI', Arial, sans-serif;
  color: #172033;
  background: #f1f5f9;
  font-synthesis: none;
}
body { margin: 0; display: block; min-width: 320px; }
#root { width: 100%; max-width: none; margin: 0; padding: 0; text-align: left; }
.layout { display: flex; min-height: 100vh; }
aside {
  width: 240px; flex-shrink: 0;
  background: #12243c; color: white;
  padding: 24px 16px;
}
.brand { padding: 10px 8px 24px; }
.brand h2 { margin: 0 0 6px; color: white; }
.brand small { color: #aabbd0; }
.nav-label {
  font-size: 11px; letter-spacing: 1.5px;
  color: #9db0c7; margin: 25px 8px 12px;
}
aside button {
  width: 100%; text-align: left;
  background: transparent; color: #cdd9e8;
  margin-bottom: 5px; padding: 12px;
}
aside button.active, aside button:hover {
  background: #28486d; color: white;
}
main { flex: 1; min-width: 0; padding: 30px; }
header {
  display: flex; justify-content: space-between;
  align-items: center; gap: 16px;
  margin-bottom: 24px;
}
h1 { font-size: 26px; margin: 0; line-height: 1.3; }
header p, .muted { color: #64748b; }
.tag {
  background: #dbeafe; color: #1d4ed8;
  padding: 8px 12px; border-radius: 6px;
  font-size: 12px; font-weight: 600;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px; margin-bottom: 24px;
}
.metrics > div, .panel {
  background: white; border: 1px solid #e2e8f0;
  border-radius: 12px; padding: 24px;
  box-shadow: 0 3px 12px #00000005;
}
.metrics small { color: #64748b; }
.metrics h2 { margin: 10px 0 0; font-size: 22px; }
.panel h2 { margin-top: 0; }
.fields {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
}
label {
  display: block; font-size: 14px;
  font-weight: 500; margin-bottom: 16px;
}
input:not([type="checkbox"]) {
  display: block; width: 100%; margin-top: 8px;
  padding: 12px; border: 1px solid #cbd5e1;
  border-radius: 7px; background: white;
  color: #172033; font: inherit;
}
.checks, .actions {
  display: flex; gap: 14px;
  flex-wrap: wrap; margin: 20px 0;
}
.checks label {
  display: flex; align-items: center; gap: 8px;
}
button {
  border: none; border-radius: 7px;
  background: #2563eb; color: white;
  padding: 12px 20px; font: inherit;
  font-weight: 500; cursor: pointer;
}
button:hover { background: #1d4ed8; }
button:disabled { opacity: .6; cursor: wait; }
.response {
  margin-top: 24px; border-top: 1px solid #e2e8f0;
  padding-top: 16px;
}
pre {
  background: #f8fafc; color: #334155;
  padding: 18px; border-radius: 8px;
  max-height: 450px; overflow: auto;
  font-size: 13px; white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.error {
  margin-top: 20px; background: #fee2e2;
  color: #991b1b; padding: 14px; border-radius: 6px;
}
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td {
  text-align: left; padding: 12px;
  border-bottom: 1px solid #e2e8f0;
}
th { background: #f1f5f9; }
footer {
  color: #64748b; font-size: 12px;
  text-align: center; padding: 30px;
}
@media (max-width: 800px) {
  .layout { flex-direction: column; }
  aside { width: 100%; }
  main { padding: 16px; }
  .fields, .metrics { grid-template-columns: 1fr; }
  header { flex-wrap: wrap; }
}
`;

const modules = [
  "Registration",
  "Payment",
  "Allocation",
  "Admit Card",
  "Results",
  "Exam Centres",
  "Scan Batches",
  "Answer Keys",
  "Merit List",
  "System Status"
];

export default function App() {
  const [page, setPage] = useState("Registration");
  const [candidateId, setCandidateId] = useState(
    localStorage.getItem("candidateId") ||
    "e2cca2b5-b782-42fb-b8e7-fcb41848fa3e"
  );

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("2000-05-15");
  const [districts, setDistricts] = useState([1, 2, 3]);
  const [waiver, setWaiver] = useState(true);
  const [ground, setGround] = useState(false);
  const [scribe, setScribe] = useState(false);
  const [version, setVersion] = useState(2);
  const [batchId, setBatchId] = useState("");
  const [output, setOutput] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function api(
    port: number,
    path: string,
    method = "GET",
    body?: unknown
  ) {
    const response = await fetch(
      `${import.meta.env.VITE_API_BASE_URL || `http://localhost:${port}`}${import.meta.env.VITE_API_BASE_URL ? `/api/${port}` : ""}${path}`,
      {
        method,
        headers: {
          "Content-Type": "application/json"
        },
        body: body === undefined
          ? undefined
          : JSON.stringify(body)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.message || JSON.stringify(data)
      );
    }

    return data;
  }

  async function run(action: () => Promise<any>) {
    setBusy(true);
    setError("");
    setOutput(null);

    try {
      setOutput(await action());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  function button(
    label: string,
    action: () => Promise<any>
  ) {
    return (
      <button disabled={busy}
        onClick={() => run(action)}>
        {busy ? "Please wait..." : label}
      </button>
    );
  }

  function navigate(value: string) {
    setPage(value);
    setOutput(null);
    setError("");
  }

  async function register() {
    const data = await api(
      3001, "/candidates", "POST", {
        name,
        email,
        phone,
        dateOfBirth: dob,
        districtPreference1: districts[0],
        districtPreference2: districts[1],
        districtPreference3: districts[2],
        needsGroundFloor: ground,
        needsScribe: scribe,
        feeWaiver: waiver
      }
    );

    setCandidateId(data.candidateId);
    localStorage.setItem(
      "candidateId", data.candidateId
    );

    return data;
  }

  async function reviseKey() {
    const keys = await api(3006, "/answer-keys");

    if (!keys.length) {
      throw new Error("No existing answer key");
    }

    const latest = keys.reduce(
      (a: any, b: any) =>
        a.version > b.version ? a : b
    );

    const revised = JSON.parse(
      JSON.stringify(latest.keys)
    );

    for (const shift of Object.keys(revised)) {
      const paper = revised[shift];

      for (let i = 0; i < 3; i++) {
        const options = ["A", "B", "C", "D"];

        const current = Array.isArray(paper[i])
          ? paper[i][0] : "A";

        paper[i] = [
          options[
            (options.indexOf(current) + 1) % 4
          ]
        ];
      }

      const dropIndex = paper.findIndex(
        (q: unknown, i: number) =>
          i >= 3 && q !== "DROPPED"
      );

      if (dropIndex >= 0) {
        paper[dropIndex] = "DROPPED";
      }
    }

    const next = latest.version + 1;

    await api(3006, "/answer-keys", "POST", {
      version: next,
      reason: "Demo answer key revision",
      keys: revised
    });

    setVersion(next);

    return api(
      3006, `/scoring/run/${next}`, "POST"
    );
  }

  return (
    <>
      <style>{styles}</style>

      <div className="layout">
        <aside>
          <div className="brand">
            <h2>ParikshaHub</h2>
            <small>Recruitment Management</small>
          </div>

          <p className="nav-label">
            CANDIDATE PORTAL
          </p>

          {modules.slice(0, 5).map(title => (
            <button key={title}
              className={page === title ? "active" : ""}
              onClick={() => navigate(title)}>
              {title}
            </button>
          ))}

          <p className="nav-label">
            ADMIN DASHBOARD
          </p>

          {modules.slice(5).map(title => (
            <button key={title}
              className={page === title ? "active" : ""}
              onClick={() => navigate(title)}>
              {title}
            </button>
          ))}
        </aside>

        <main>
          <header>
            <div>
              <h1>Saptagiri State Recruitment Board</h1>
              <p>Examination Management Platform</p>
            </div>
            <span className="tag">DEMO MODE</span>
          </header>

          <div className="metrics">
            <div>
              <small>Platform</small>
              <h2>ParikshaHub</h2>
            </div>
            <div>
              <small>Examination</small>
              <h2>150 Questions</h2>
            </div>
            <div>
              <small>Standard Fee</small>
              <h2>₹500</h2>
            </div>
          </div>

          <section className="panel">
            <h2>{page}</h2>

            {page !== "Registration" &&
              modules.slice(0, 5).includes(page) && (
                <label>
                  Candidate ID
                  <input value={candidateId}
                    onChange={e => {
                      setCandidateId(e.target.value);
                      localStorage.setItem(
                        "candidateId", e.target.value
                      );
                    }}
                  />
                </label>
              )}

            {page === "Registration" && (
              <>
                <p className="muted">
                  Register for the recruitment examination.
                </p>

                <div className="fields">
                  <label>
                    Full Name
                    <input value={name}
                      placeholder="Enter full name"
                      onChange={e => setName(e.target.value)}
                    />
                  </label>

                  <label>
                    Email
                    <input type="email" value={email}
                      placeholder="Enter email"
                      onChange={e => setEmail(e.target.value)}
                    />
                  </label>

                  <label>
                    Phone
                    <input value={phone}
                      placeholder="Enter phone number"
                      onChange={e => setPhone(e.target.value)}
                    />
                  </label>

                  <label>
                    Date of Birth
                    <input type="date" value={dob}
                      onChange={e => setDob(e.target.value)}
                    />
                  </label>

                  {districts.map((value, i) => (
                    <label key={i}>
                      District Preference {i + 1}
                      <input type="number"
                        min="1" max="30"
                        value={value}
                        onChange={e => {
                          const next = [...districts];
                          next[i] = Number(e.target.value);
                          setDistricts(next);
                        }}
                      />
                    </label>
                  ))}
                </div>

                <div className="checks">
                  <label>
                    <input type="checkbox"
                      checked={waiver}
                      onChange={e => setWaiver(e.target.checked)}
                    />
                    Fee waiver
                  </label>

                  <label>
                    <input type="checkbox"
                      checked={ground}
                      onChange={e => setGround(e.target.checked)}
                    />
                    Ground floor required
                  </label>

                  <label>
                    <input type="checkbox"
                      checked={scribe}
                      onChange={e => setScribe(e.target.checked)}
                    />
                    Scribe required
                  </label>
                </div>

                {button("Register Candidate", register)}
              </>
            )}

            {page === "Payment" &&
              button("Initiate Payment", () =>
                api(3002, "/payments/initiate", "POST", {
                  candidateId,
                  idempotencyKey: `portal-${candidateId}`
                })
              )}

            {page === "Allocation" &&
              button("Allocate Exam Centre", () =>
                api(3003, "/allocations", "POST", {
                  candidateId
                })
              )}

            {page === "Admit Card" && (
              <div className="actions">
                {button("Check Status", () =>
                  api(3004, `/admit-cards/${candidateId}`)
                )}

                <button onClick={() =>
                  window.open(
                    `${import.meta.env.VITE_API_BASE_URL ? `${import.meta.env.VITE_API_BASE_URL}/api/3004` : "http://localhost:3004"}/admit-cards/${candidateId}/download`,
                    "_blank"
                  )
                }>
                  Download PDF
                </button>
              </div>
            )}

            {page === "Results" &&
              button("View Result History", () =>
                api(3006, `/results/${candidateId}`)
              )}

            {page === "Exam Centres" && (
              <div className="actions">
                {button("View Centres", () =>
                  api(3003, "/centres")
                )}
                {button("View Shifts", () =>
                  api(3003, "/shifts")
                )}
                {button("View Allocations", () =>
                  api(3003, "/allocations")
                )}
              </div>
            )}

            {page === "Scan Batches" && (
              <>
                <label>
                  Batch ID
                  <input value={batchId}
                    placeholder="Enter simulator batch ID"
                    onChange={e => setBatchId(e.target.value)}
                  />
                </label>

                {button("Check Batch Progress", () =>
                  api(3005, `/scan-batches/${batchId}`)
                )}
              </>
            )}

            {page === "Answer Keys" && (
              <div className="actions">
                {button("View Answer Keys", () =>
                  api(3006, "/answer-keys")
                )}
                {button("Revise Key and Rescore", reviseKey)}
              </div>
            )}

            {page === "Merit List" && (
              <>
                <label>
                  Answer Key Version
                  <input type="number" min="1"
                    value={version}
                    onChange={e =>
                      setVersion(Number(e.target.value))
                    }
                  />
                </label>

                {button("Load Merit List", () =>
                  api(3006, `/merit/${version}`)
                )}
              </>
            )}

            {page === "System Status" &&
              button("Check All Services", async () =>
                Promise.all(
                  [3001, 3002, 3003, 3004, 3005, 3006]
                    .map(async port => {
                      try {
                        return {
                          port,
                          ...(await api(port, "/health"))
                        };
                      } catch {
                        return { port, status: "offline" };
                      }
                    })
                )
              )}

            {error && (
              <div className="error">{error}</div>
            )}

            {output !== null && (
              <div className="response">
                <h3>Operation Response</h3>

                {page === "Merit List" &&
                  Array.isArray(output) ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Rank</th>
                            <th>Candidate</th>
                            <th>Raw Marks</th>
                            <th>Normalised</th>
                          </tr>
                        </thead>
                        <tbody>
                          {output.map((r: any) => (
                            <tr key={r.id}>
                              <td>{r.rank}</td>
                              <td>{r.candidateId}</td>
                              <td>{r.rawMarks}</td>
                              <td>{r.normalisedMarks}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <pre>
                      {JSON.stringify(output, null, 2)}
                    </pre>
                  )}
              </div>
            )}
          </section>

          <footer>
            ParikshaHub · Software Engineering Assessment
          </footer>
        </main>
      </div>
    </>
  );
}
