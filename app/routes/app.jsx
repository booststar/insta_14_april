import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { AppProvider as PolarisAppProvider } from "@shopify/polaris";
import enTranslations from "@shopify/polaris/locales/en.json";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import { authenticate } from "../shopify.server";

export const links = () => [
  { rel: "preload", href: polarisStyles, as: "style" },
  { rel: "stylesheet", href: polarisStyles },
];

import { isAppAdminShop } from "../utils/admin.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const isAppAdmin = isAppAdminShop(shop);

  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    isAppAdmin,
  };
};

import { useEffect } from "react";
import { useNavigate, Link } from "react-router";
import { NavMenu } from "@shopify/app-bridge-react";

function CustomLink({ to, url, children, external, ...rest }) {
  const target = to || url;
  if (!target) return <button {...rest}>{children}</button>;
  if (
    external ||
    target.startsWith("http:") ||
    target.startsWith("https:") ||
    target.startsWith("//") ||
    target.startsWith("mailto:") ||
    target.startsWith("tel:") ||
    target.startsWith("#")
  ) {
    return (
      <a
        href={target}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        {...rest}
      >
        {children}
      </a>
    );
  }
  return (
    <Link to={target} {...rest}>
      {children}
    </Link>
  );
}

export default function App() {
  const { apiKey, isAppAdmin } = useLoaderData();
  const navigate = useNavigate();

  // Hidden shortcut: Ctrl + Shift + E (or Cmd + Shift + E) opens internal Email Analytics for anyone who knows it
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "E" || e.key === "e")) {
        e.preventDefault();
        navigate("/app/emails");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navigate]);

  return (
    <AppProvider embedded apiKey={apiKey}>
      <PolarisAppProvider i18n={enTranslations} linkComponent={CustomLink}>
        <NavMenu>
          {/* Four items on purpose. Plans and Guide & Setup are not places a
              merchant works — they are read once and left, so they live as rows
              in the dashboard's Explore card instead of as peers of the editor.
              Contact Support stays: it is the one thing a merchant hunts for
              when something is wrong, and it should never be a scroll away. */}
          <Link to="/app" rel="home">Home</Link>
          <Link to="/app/tagging">Product Tagging</Link>
          <Link to="/app/analytics">Analytics</Link>
          <Link to="/app/support">Contact Support</Link>
          {isAppAdmin && <Link to="/app/emails">Email Tracker</Link>}
        </NavMenu>
        <Outlet />
      </PolarisAppProvider>
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
