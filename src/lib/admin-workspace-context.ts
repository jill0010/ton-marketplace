import {createContext} from "react";
import type {WorkspaceLease} from "./admin-workspace-rpc";
export const WorkspaceAuthorityContext=createContext<WorkspaceLease|null>(null);
