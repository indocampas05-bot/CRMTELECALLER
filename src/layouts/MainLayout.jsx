import React, { useState } from "react";
import Sidebar from "../components/Sidebar/Sidebar";
import Navbar from "../components/Navbar/Navbar";
import FollowUpReminders from "../components/FollowUpReminders/FollowUpReminders";
import IncomingSimCall from "../components/IncomingSimCall/IncomingSimCall";
import CallAudioRecorder from "../components/CallAudioRecorder";
import { useAuth } from "../context/AuthContext";
import CompanionAccountStatus from "../components/CompanionAccountStatus";
import "./MainLayout.css";

const MainLayout = ({ children, activePage, onNavigate }) => {
  const [collapsed, setCollapsed] = useState(false);
  const { user } = useAuth();
  const sessionKey = user?.username || "no-agent";

  return (
    <div className="layout">
      <Sidebar
        activePage={activePage}
        onNavigate={onNavigate}
        collapsed={collapsed}
      />

      <div className={`main-content ${collapsed ? "expanded" : ""}`}>
        <Navbar toggleSidebar={() => setCollapsed(!collapsed)} />
        <div className="page-content">
          {user && String(activePage || "").toLowerCase().replace(/[^a-z]/g, "").includes("callpanel") &&
            <CompanionAccountStatus key={sessionKey} username={user.username} />}
          {children}
        </div>
      </div>

      {/* Pops up when a scheduled follow-up date/time arrives (works on every page) */}
      <FollowUpReminders onNavigate={onNavigate} />
      {user && <>
        <IncomingSimCall key={"incoming-" + sessionKey} />
        <CallAudioRecorder key={"recorder-" + sessionKey} />
      </>}
    </div>
  );
};

export default MainLayout;