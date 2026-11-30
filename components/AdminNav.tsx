"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  FaHome,
  FaUsers,
  FaUserGraduate,
  FaUserShield,
  FaBuilding,
  FaCheckCircle,
  FaMoneyBillWave,
  FaExclamationTriangle,
  FaChartBar,
  FaCog,
} from "react-icons/fa";
import {
  GoSidebarCollapse,
  GoSidebarExpand,
} from "react-icons/go";
import { FiMenu, FiX } from "react-icons/fi";

export default function AdminNav() {
  const pathname = usePathname();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const items = [
    { label: "Overview", href: "/dashboard/admin", icon: FaHome },
    { label: "Users", href: "/dashboard/admin/users", icon: FaUsers },
    { label: "Students", href: "/dashboard/admin/students", icon: FaUserGraduate },
    { label: "Agents / Owners", href: "/dashboard/admin/agents", icon: FaUserShield },
    { label: "Properties", href: "/dashboard/admin/properties", icon: FaBuilding },
    { label: "Pending Approvals", href: "/dashboard/admin/approvals", icon: FaCheckCircle },
    { label: "Payments", href: "/dashboard/admin/payments", icon: FaMoneyBillWave },
    { label: "Disputes", href: "/dashboard/admin/disputes", icon: FaExclamationTriangle },
    { label: "Reports", href: "#", icon: FaChartBar },
    { label: "Settings", href: "#", icon: FaCog },
  ];

  const navigation = (
    <nav className="flex-1 space-y-2 overflow-y-auto p-4">
      {items.map((item) => {
        const Icon = item.icon;

        const active =
          item.href !== "#" &&
          (item.href === "/dashboard/admin"
            ? pathname === item.href
            : pathname.startsWith(item.href));

        return (
          <Link
            key={item.label}
            href={item.href}
            title={collapsed ? item.label : undefined}
            onClick={() => setMobileOpen(false)}
            className={`flex items-center ${
              collapsed ? "lg:justify-center lg:px-3" : "gap-3 px-4"
            } rounded-xl py-3 font-semibold transition ${
              active
                ? "bg-[#075e3b]/10 text-[#075e3b]"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Icon className="shrink-0 text-lg" />

            <span className={collapsed ? "lg:hidden" : ""}>
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );

  const adminInfo = (
    <div className="border-t border-slate-100 p-4">
      <div className="rounded-xl bg-[#075e3b]/5 p-4">
        <p className="text-sm font-semibold text-slate-800">
          Administrator
        </p>

        <p className="mt-1 text-xs text-slate-500">
          Manage NSUK Nest from here.
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* MOBILE HEADER */}
      <header className="fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 lg:hidden">
        <Link href="/" className="text-xl font-bold text-[#075e3b]">
          NSUK Nest
        </Link>

        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
        >
          {mobileOpen ? <FiX size={24} /> : <FiMenu size={24} />}
        </button>
      </header>

      {/* MOBILE OVERLAY */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* MOBILE SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200 bg-white transition-transform duration-300 lg:hidden ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-20 items-center justify-between border-b border-slate-100 px-6">
          <Link
            href="/"
            onClick={() => setMobileOpen(false)}
            className="text-xl font-bold text-[#075e3b]"
          >
            NSUK Nest
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <FiX size={22} />
          </button>
        </div>

        {navigation}
        {adminInfo}
      </aside>

      {/* DESKTOP SIDEBAR */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-300 lg:flex ${
          collapsed ? "w-[76px]" : "w-64"
        }`}
      >
        <div
          className={`flex h-20 shrink-0 items-center border-b border-slate-100 ${
            collapsed ? "justify-center px-2" : "justify-between px-5"
          }`}
        >
          <Link
            href="/"
            className="whitespace-nowrap text-xl font-bold text-[#075e3b]"
          >
            {collapsed ? "" : "NSUK Nest"}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-[#075e3b]"
          >
            {collapsed ? (
              <GoSidebarCollapse size={20} />
            ) : (
              <GoSidebarExpand size={20} />
            )}
          </button>
        </div>

        {navigation}
        {!collapsed && adminInfo}
      </aside>
    </>
  );
}