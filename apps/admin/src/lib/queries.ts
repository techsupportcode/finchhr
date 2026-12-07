"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

const LOOKUP = { staleTime: 5 * 60_000 };

export const useCompanies = () => useQuery({ queryKey: ["companies"], queryFn: api.companies, ...LOOKUP });
export const useDepartments = () => useQuery({ queryKey: ["departments"], queryFn: api.departments, ...LOOKUP });
export const useBuildings = () => useQuery({ queryKey: ["buildings"], queryFn: api.buildings, ...LOOKUP });
export const useGrades = () => useQuery({ queryKey: ["grades"], queryFn: api.grades, ...LOOKUP });
export const useEmployees = () => useQuery({ queryKey: ["employees"], queryFn: api.employees, staleTime: 60_000 });
export const useEmployee = (id: string) => useQuery({ queryKey: ["employee", id], queryFn: () => api.employee(id) });
