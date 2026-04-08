export default function NotFoundPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "#111317",
        color: "#f7f8fa",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ textAlign: "center" }}>
        <p style={{ opacity: 0.7, marginBottom: "12px" }}>Agent Arena</p>
        <h1 style={{ fontSize: "32px", marginBottom: "12px" }}>404 오류</h1>
        <p style={{ opacity: 0.8 }}>페이지를 찾을 수 없습니다.</p>
      </div>
    </main>
  );
}
