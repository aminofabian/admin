import { API_BASE_URL, TOKEN_KEY } from '@/lib/constants/api';
import { endSessionOnUnauthorized } from '@/lib/auth/end-session-on-unauthorized';
import { storage } from '@/lib/utils/storage';
import type { ApiError } from '@/types';

// Production mode check
const IS_PROD = process.env.NODE_ENV === 'production';

interface RequestConfig extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getHeaders(isMultipart = false): HeadersInit {
    const headers: HeadersInit = {};
    
    if (!isMultipart) {
      headers['Content-Type'] = 'application/json';
    }

    const token = storage.get(TOKEN_KEY);
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    return headers;
  }

  private buildUrl(endpoint: string, params?: Record<string, string | number | boolean | undefined>): string {
    let fullUrl: string;
    
    // Handle local Next.js API routes (start with 'api/')
    if (endpoint.startsWith('api/')) {
      fullUrl = `/${endpoint}`;
    } else {
      // Handle backend API routes
      if (!this.baseUrl) {
        throw new Error('API_BASE_URL is not configured. Please set NEXT_PUBLIC_API_URL in your .env.local file.');
      }
      fullUrl = `${this.baseUrl}${endpoint}`;
    }
    
    // Append query parameters for all routes
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          searchParams.append(key, String(value));
        }
      });
      const queryString = searchParams.toString();
      if (queryString) {
        fullUrl += `?${queryString}`;
      }
    }

    return fullUrl;
  }

  private async handleResponse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      let errorData: ApiError;
      let rawResponseText = '';
      
      try {
        rawResponseText = await response.text();
        try {
          errorData = JSON.parse(rawResponseText);
        } catch {
          errorData = {
            status: 'error',
            message: `HTTP ${response.status}: ${response.statusText}`,
            detail: rawResponseText.substring(0, 200) || 'No response body',
          };
        }
      } catch {
        errorData = {
          status: 'error',
          message: `HTTP ${response.status}: ${response.statusText}`,
          detail: 'Failed to read response body',
        };
      }

      // Safely extract endpoint from URL
      let endpoint = '';
      try {
        if (response.url) {
          if (this.baseUrl && response.url.startsWith(this.baseUrl)) {
            endpoint = response.url.replace(this.baseUrl, '');
          } else if (response.url.startsWith('/')) {
            endpoint = response.url;
          } else {
            // Try to extract path from full URL
            try {
              const urlObj = new URL(response.url);
              endpoint = urlObj.pathname + urlObj.search;
            } catch {
              endpoint = response.url;
            }
          }
        }
      } catch {
        endpoint = 'unknown';
      }

      // Error details are available in the thrown error object
      // No need to log here - errors are handled by the calling code

      if (endSessionOnUnauthorized(response.status)) {
        console.warn('🚨 Access token missing or expired - redirecting to login page');
        const authError: ApiError = {
          status: 'error',
          message: 'Your session has expired. Please login again.',
          code: 'AUTH_REQUIRED',
        };
        (authError as { _isAuthError?: boolean })._isAuthError = true;
        throw authError;
      }

      // Attach the numeric HTTP status so callers can distinguish 400/409/etc.
      // (the `status` field above is the backend's string status, e.g. 'error').
      throw { ...errorData, statusCode: response.status };
    }

    // 204 / empty 200 bodies are valid for DELETE and some PATCH responses.
    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      return { raw: text } as T;
    }
  }

  async get<T>(endpoint: string, config?: RequestConfig): Promise<T> {
    const url = this.buildUrl(endpoint, config?.params);
    const headers = this.getHeaders();
    
    // Enhanced logging for agent filter requests
    const hasAgentFilter = config?.params && ('agent' in config.params || 'agent_id' in config.params);
    const hasUsernameEmailFilter = config?.params && ('username' in config.params || 'email' in config.params);
    const isTransactionsEndpoint = endpoint.includes('/transactions/');
    
    if (isTransactionsEndpoint && (hasUsernameEmailFilter || hasAgentFilter)) {
      console.log('🔵 API GET (Transactions with filters):', { 
        endpoint, 
        fullUrl: url,
        params: config?.params,
        username: config?.params?.username,
        email: config?.params?.email,
        agent: config?.params?.agent,
        agent_id: config?.params?.agent_id,
        hasAuthToken: !!((headers as Record<string, string>)['Authorization']),
        allParamKeys: Object.keys(config?.params || {}),
      });
    } else if (hasAgentFilter) {
      console.log('🔵 API GET (Agent Filter):', { 
        endpoint, 
        fullUrl: url,
        params: config?.params,
        agent: config?.params?.agent,
        agent_id: config?.params?.agent_id,
        hasAuthToken: !!((headers as Record<string, string>)['Authorization']),
      });
    } else {
      console.log('🔵 API GET:', { 
        endpoint, 
        url, 
        params: config?.params,
        hasAuthToken: !!((headers as Record<string, string>)['Authorization']),
      });
    }
    
    try {
      const response = await fetch(url, {
        ...config,
        method: 'GET',
        headers,
      });

      // Log response for agent filter requests
      if (hasAgentFilter) {
        console.log('📥 API Response (Agent Filter):', {
          status: response.status,
          statusText: response.statusText,
          url: response.url,
          ok: response.ok,
        });
      }

      const result = await this.handleResponse<T>(response);
      
      // Log result for agent filter requests
      if (hasAgentFilter && result && typeof result === 'object') {
        const resultObj = result as { count?: number; results?: unknown[] };
        console.log(' API Result (Agent Filter):', {
          count: resultObj.count,
          resultsLength: resultObj.results?.length ?? 0,
          hasResults: (resultObj.results?.length ?? 0) > 0,
        });
      }
      
      return result;
    } catch (error: unknown) {
      // Handle network errors
      if (error instanceof Error && error.name === 'TypeError' && error.message === 'Failed to fetch') {
        const networkError = {
          status: 'error',
          message: `Cannot connect to server. Please check if the API is running at ${this.baseUrl}`,
          detail: `Failed to fetch ${endpoint}`,
        };
        if (!IS_PROD) {
          console.error('🔴 Network Error:', networkError);
        }
        throw networkError;
      }
      throw error;
    }
  }

  async post<T>(endpoint: string, data?: unknown, config?: RequestConfig): Promise<T> {
    const isFormData = data instanceof FormData;
    const url = this.buildUrl(endpoint, config?.params);
    
    console.log('🟢 API POST:', {
      endpoint,
      url,
      data: isFormData ? '[FormData]' : data,
      params: config?.params,
    });

    try {
      const headers = this.getHeaders(isFormData);
      console.log('📤 Request Headers:', headers);
      
      const response = await fetch(url, {
        ...config,
        method: 'POST',
        headers,
        body: isFormData ? data : JSON.stringify(data),
      });

      console.log('📥 Response Status:', response.status, response.statusText);
      
      return this.handleResponse<T>(response);
    } catch (error: unknown) {
      // Handle network errors
      if (error instanceof Error && error.name === 'TypeError' && error.message === 'Failed to fetch') {
        const networkError = {
          status: 'error',
          message: `Cannot connect to server. Please check if the API is running at ${this.baseUrl}`,
          detail: `Failed to fetch ${endpoint}`,
        };
        if (!IS_PROD) {
          console.error('🔴 Network Error:', networkError);
        }
        throw networkError;
      }
      throw error;
    }
  }

  async put<T>(endpoint: string, data?: unknown, config?: RequestConfig): Promise<T> {
    const isFormData = data instanceof FormData;
    const url = this.buildUrl(endpoint, config?.params);
    
    const response = await fetch(url, {
      ...config,
      method: 'PUT',
      headers: this.getHeaders(isFormData),
      body: isFormData ? data : JSON.stringify(data),
    });

    return this.handleResponse<T>(response);
  }

  async patch<T>(endpoint: string, data?: unknown, config?: RequestConfig): Promise<T> {
    const isFormData = data instanceof FormData;
    const url = this.buildUrl(endpoint, config?.params);
    
    const response = await fetch(url, {
      ...config,
      method: 'PATCH',
      headers: this.getHeaders(isFormData),
      body: isFormData ? data : JSON.stringify(data),
    });

    return this.handleResponse<T>(response);
  }

  async delete<T>(endpoint: string, config?: RequestConfig): Promise<T> {
    const url = this.buildUrl(endpoint, config?.params);
    
    const response = await fetch(url, {
      ...config,
      method: 'DELETE',
      headers: this.getHeaders(),
    });

    return this.handleResponse<T>(response);
  }
}

export const apiClient = new ApiClient(API_BASE_URL);

