import type { NextPageContext } from "next";

interface ErrorPageProps {
  statusCode?: number;
}

function ErrorPage({ statusCode }: ErrorPageProps) {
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
        <h1 style={{ fontSize: "32px", marginBottom: "12px" }}>
          {statusCode ? `${statusCode} 오류` : "클라이언트 오류"}
        </h1>
        <p style={{ opacity: 0.8 }}>페이지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
      </div>
    </main>
  );
}

ErrorPage.getInitialProps = ({ res, err }: NextPageContext): ErrorPageProps => {
  const statusCode = res?.statusCode ?? (err ? 500 : 404);
  return { statusCode };
};

export default ErrorPage;
