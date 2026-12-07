import React, { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTaskStore } from '../stores/task.store';
import { useAuthStore } from '../stores/auth.store';
import { api } from '../services/api';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Card } from '../components/common/Card';
import {
  TaskDescriptionReviewPanel,
  type TaskDescriptionReviewState,
} from '../components/chat/TaskDescriptionReviewPanel';
import { uploadImageToCloudinary } from '../utils/cloudinaryUpload';
import toast from 'react-hot-toast';
import { translateLocationLabel } from '../utils/locationLabel';
import {
  SparklesIcon,
  CurrencyDollarIcon,
  CalendarIcon,
  MapPinIcon,
  DocumentTextIcon,
  TagIcon,
  CheckCircleIcon,
  ClockIcon,
  UserGroupIcon,
  LightBulbIcon,
  ArrowRightIcon,
  PaperClipIcon,
} from '@heroicons/react/24/outline';

interface TaskFormData {
  title: string;
  description: string;
  category: string;
  location: string;
  latitude?: number;
  longitude?: number;
  budget?: number;
  maxBids?: number;
  deadline?: string;
  imageUrls?: string[];
}

function formatVndInput(value?: number): string {
  if (!value || value <= 0) return '';
  return value.toLocaleString('en-US');
}

function parseVndInput(rawValue: string): number | undefined {
  const digitsOnly = rawValue.replace(/\D/g, '');
  if (!digitsOnly) return undefined;
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return parsed;
}

function getDateTimeLocalNow(): string {
  const now = new Date();
  const tzOffsetMs = now.getTimezoneOffset() * 60 * 1000;
  const localNow = new Date(now.getTime() - tzOffsetMs);
  return localNow.toISOString().slice(0, 16);
}

export const TaskPostPage: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { createTask, tasks } = useTaskStore();
  const user = useAuthStore((state) => state.user);
  const [aiBudgetSuggestion, setAiBudgetSuggestion] = useState<{
    suggestedBudget: number;
    suggestedMin?: number;
    suggestedMax?: number;
    currency?: string;
    explanation?: string;
    factorsUsed?: string[];
  } | null>(null);
  const [isGettingAiBudgetSuggestion, setIsGettingAiBudgetSuggestion] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [descriptionReview, setDescriptionReview] = useState<TaskDescriptionReviewState | null>(null);
  const descriptionReviewRef = useRef<TaskDescriptionReviewState | null>(null);
  const lastDescriptionReviewKey = useRef<string | null>(null);
  const latestDescriptionReviewKey = useRef('');
  const approvedDescriptionKey = useRef<string | null>(null);
  const continueWithoutReviewKey = useRef<string | null>(null);
  const [isPublishingTask, setIsPublishingTask] = useState(false);
  const minDeadlineValue = getDateTimeLocalNow();
  const districtOptions = [
    'District 1',
    'District 2',
    'District 3',
    'District 4',
    'District 5',
    'District 6',
    'District 7',
    'District 8',
    'District 9',
    'District 10',
    'District 11',
    'District 12',
    'Binh Thanh',
    'Phu Nhuan',
    'Go Vap',
    'Tan Binh',
    'Tan Phu',
    'Thu Duc',
  ];
  const categoryCounts = tasks.reduce<Record<string, number>>((acc, task) => {
    acc[task.category] = (acc[task.category] || 0) + 1;
    return acc;
  }, {});

  const { control, register, handleSubmit, watch, getValues, setFocus, setValue, formState: { errors, isSubmitting } } = useForm<TaskFormData>();
  const descriptionRegistration = register('description', {
    required: t('taskPost.descriptionRequired'),
    minLength: { value: 20, message: t('taskPost.descriptionMinLength') },
  });
  const reviewTitle = String(watch('title') || '').trim();
  const reviewCategory = String(watch('category') || '');
  const reviewDescription = String(watch('description') || '').trim();
  const currentDescriptionReviewKey = JSON.stringify([
    reviewTitle,
    reviewCategory,
    reviewDescription,
  ]);
  latestDescriptionReviewKey.current = currentDescriptionReviewKey;
  const visibleDescriptionReview =
    descriptionReview?.key === currentDescriptionReviewKey ? descriptionReview : null;

  const updateDescriptionReview = (review: TaskDescriptionReviewState | null) => {
    descriptionReviewRef.current = review;
    setDescriptionReview(review);
  };

  useEffect(() => {
    if (!user) {
      navigate('/');
      return;
    }
    const role = String(user.role || '').toUpperCase();
    if (role !== 'REQUESTER' && role !== 'CLIENT') {
      toast.error(t('taskPost.onlyRequesters'));
      navigate('/browse-tasks');
    }
  }, [navigate, user]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('connectmytask-form-schema', {
        detail: {
          page: 'task-post',
          fields: [
            { name: 'title', required: true, type: 'text' },
            { name: 'description', required: true, type: 'text' },
            { name: 'category', required: true, type: 'select' },
            { name: 'location', required: true, type: 'text' },
            { name: 'budget', required: false, type: 'number' },
            { name: 'maxBids', required: false, type: 'number' },
            { name: 'deadline', required: false, type: 'datetime' },
          ],
        },
      })
    );

    const subscription = watch((values) => {
      window.dispatchEvent(
        new CustomEvent('connectmytask-form-state', {
          detail: values,
        })
      );
    });

    return () => {
      subscription.unsubscribe();
      window.dispatchEvent(
        new CustomEvent('connectmytask-form-schema', {
          detail: null,
        })
      );
    };
  }, [watch]);

  useEffect(() => {
    const handleFormUpdate = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail || typeof detail !== 'object') return;
      const { field, value } = detail as { field: string; value: any };
      if (typeof field !== 'string') return;
      setValue(field as keyof TaskFormData, value, {
        shouldValidate: true,
        shouldDirty: true,
      });
    };

    window.addEventListener('connectmytask-task-form-update', handleFormUpdate as EventListener);
    return () => window.removeEventListener('connectmytask-task-form-update', handleFormUpdate as EventListener);
  }, [setValue]);

  const categories = [
    { value: 'DELIVERY', label: 'Delivery', icon: '🚚', color: 'bg-blue-50 text-blue-600' },
    { value: 'HOME_REPAIR', label: 'Home Repair', icon: '🔧', color: 'bg-orange-50 text-orange-600' },
    { value: 'CLEANING', label: 'Cleaning', icon: '✨', color: 'bg-cyan-50 text-cyan-600' },
    { value: 'IT_SUPPORT', label: 'IT Support', icon: '💻', color: 'bg-indigo-50 text-indigo-600' },
    { value: 'PERSONAL_ASSISTANT', label: 'Personal Assistant', icon: '👤', color: 'bg-purple-50 text-purple-600' },
    { value: 'MOVING', label: 'Moving', icon: '📦', color: 'bg-yellow-50 text-yellow-600' },
    { value: 'TUTORING', label: 'Tutoring', icon: '📚', color: 'bg-green-50 text-green-600' },
    { value: 'OTHER', label: 'Other', icon: '⭐', color: 'bg-gray-50 text-gray-600' },
  ];

  const handleGetAiBudgetSuggestion = async () => {
    const formData = watch();
    if (!formData.category || !formData.location) {
      toast.error(t('taskPost.selectCategoryLocation'));
      return;
    }

    setIsGettingAiBudgetSuggestion(true);
    try {
      const title = String(formData.title || '').trim();
      const description = String(formData.description || '').trim();
      const response = await api.ai.predictPrice({
        title,
        category: formData.category,
        location: formData.location,
        budget: formData.budget,
        description: [title, description].filter(Boolean).join('. '),
        complexity: 'MEDIUM',
        urgency: 'NORMAL',
      });
      setAiBudgetSuggestion({
        suggestedBudget: Number(response.data?.suggestedBudget || response.data?.aiSuggestedPrice || 0),
        suggestedMin: response.data?.suggestedMin != null ? Number(response.data.suggestedMin) : undefined,
        suggestedMax: response.data?.suggestedMax != null ? Number(response.data.suggestedMax) : undefined,
        currency: response.data?.currency || 'VND',
        explanation: response.data?.explanation || response.data?.rationale || '',
        factorsUsed: Array.isArray(response.data?.factorsUsed) ? response.data.factorsUsed : [],
      });
      toast.success(t('taskPost.aiGenerated'));
    } catch (error) {
      toast.error(t('taskPost.aiFailed'));
    } finally {
      setIsGettingAiBudgetSuggestion(false);
    }
  };

  const handleDescriptionBlur = async () => {
    const data = getValues();
    const title = String(data.title || '').trim();
    const category = String(data.category || '');
    const description = String(data.description || '').trim();
    if (!title || !category || !description) return;

    const key = JSON.stringify([title, category, description]);
    if (lastDescriptionReviewKey.current === key) return;
    lastDescriptionReviewKey.current = key;
    updateDescriptionReview({ key, status: 'loading' });

    try {
      const { data: feedback } = await api.chat.reviewTaskDescription({
        title,
        category,
        description,
      });
      if (latestDescriptionReviewKey.current !== key) {
        if (descriptionReviewRef.current?.key === key) {
          updateDescriptionReview(null);
          lastDescriptionReviewKey.current = null;
        }
        return;
      }
      updateDescriptionReview(
        feedback.isVague
          ? {
              key,
              status: 'vague',
              feedback,
              suggestedDescription: feedback.suggestedDescription,
            }
          : { key, status: 'clear' }
      );
    } catch (error) {
      if (latestDescriptionReviewKey.current !== key) {
        if (descriptionReviewRef.current?.key === key) {
          updateDescriptionReview(null);
          lastDescriptionReviewKey.current = null;
        }
        return;
      }
      const responseMessage = isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      const message =
        responseMessage ||
        (error instanceof Error ? error.message : 'Description review failed.');
      updateDescriptionReview({ key, status: 'error', message });
      lastDescriptionReviewKey.current = null;
    }
  };

  const publishTask = async (data: TaskFormData, description: string) => {
    if (imageUrls.length > 3) {
      toast.error(t('taskPost.maxThreeImages'));
      return;
    }
    if (!user?.id) {
      toast.error(t('taskPost.loginToPost'));
      return;
    }

    setIsPublishingTask(true);
    try {
      const taskData = {
        ...data,
        description,
        budget: data.budget ? Number(data.budget) : undefined,
        maxBids: data.maxBids ? Number(data.maxBids) : undefined,
        // Backend schema accepts number or undefined. Do not send null.
        aiSuggestedPrice: aiBudgetSuggestion?.suggestedBudget ?? undefined,
        imageUrls,
      };

      const task = await createTask(taskData);
      toast.success(t('taskPost.postedSuccessfully'));
      navigate(`/tasks/${task.id}`);
    } catch (error: any) {
      const details = error?.response?.data?.details;
      const firstDetailMessage =
        Array.isArray(details) && details.length > 0
          ? details[0]?.message
          : null;
      const message =
        error?.response?.data?.message ||
        firstDetailMessage ||
        error?.message ||
        t('taskPost.postFailed');
      toast.error(message);
    } finally {
      setIsPublishingTask(false);
    }
  };

  const onSubmit = async (data: TaskFormData) => {
    if (imageUrls.length > 3) {
      toast.error(t('taskPost.maxThreeImages'));
      return;
    }
    if (!user?.id) {
      toast.error(t('taskPost.loginToPost'));
      return;
    }

    const key = JSON.stringify([
      String(data.title || '').trim(),
      String(data.category || ''),
      String(data.description || '').trim(),
    ]);
    if (approvedDescriptionKey.current === key) {
      approvedDescriptionKey.current = null;
      await publishTask(data, data.description);
      return;
    }
    if (continueWithoutReviewKey.current === key) {
      continueWithoutReviewKey.current = null;
      await publishTask(data, data.description);
      return;
    }

    const review = descriptionReviewRef.current;
    if (review?.key !== key) {
      toast('Leave the description field to run its review before posting.');
      setFocus('description');
      return;
    }
    if (review.status === 'loading') {
      toast('Description review is still running. Please wait before posting.');
      return;
    }
    if (review.status !== 'clear') return;

    await publishTask(data, data.description);
  };

  const dismissDescriptionReview = () => {
    if (descriptionReviewRef.current?.status === 'clear') {
      updateDescriptionReview(null);
      return;
    }
    updateDescriptionReview(null);
    lastDescriptionReviewKey.current = null;
  };

  const continueWithoutDescriptionReview = () => {
    const review = descriptionReviewRef.current;
    if (review?.status !== 'error') return;
    continueWithoutReviewKey.current = review.key;
    updateDescriptionReview(null);
  };

  const applyDescriptionSuggestion = (description: string) => {
    const values = getValues();
    setValue('description', description, { shouldDirty: true, shouldValidate: true });
    approvedDescriptionKey.current = JSON.stringify([
      String(values.title || '').trim(),
      String(values.category || ''),
      description.trim(),
    ]);
    updateDescriptionReview(null);
  };

  const postOriginalDescription = () => {
    const data = getValues();
    const key = JSON.stringify([
      String(data.title || '').trim(),
      String(data.category || ''),
      String(data.description || '').trim(),
    ]);
    continueWithoutReviewKey.current = key;
    updateDescriptionReview(null);
    void handleSubmit(onSubmit)();
  };

  const handleTaskImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files || []);
    if (selectedFiles.length === 0) return;

    const remainingSlots = 3 - imageUrls.length;
    if (selectedFiles.length > remainingSlots) {
      const message = `You can upload only ${remainingSlots} more image${remainingSlots === 1 ? '' : 's'}.`;
      setImageUploadError(message);
      toast.error(message);
      event.target.value = '';
      return;
    }

    setIsUploadingImages(true);
    setImageUploadError(null);

    try {
      // Upload selected files directly to Cloudinary first, then keep only secure URLs.
      const uploadedUrls = await Promise.all(
        selectedFiles.map((file) => uploadImageToCloudinary(file))
      );
      setImageUrls((prev) => [...prev, ...uploadedUrls]);
      toast.success(`Uploaded ${uploadedUrls.length} image${uploadedUrls.length > 1 ? 's' : ''}`);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Image upload failed. Please try again.';
      setImageUploadError(message);
      toast.error(message);
    } finally {
      setIsUploadingImages(false);
      event.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
      {/* Professional Background Pattern */}
      <div className="absolute inset-0">
        <div 
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage: `
              linear-gradient(to right, #e5e7eb 1px, transparent 1px),
              linear-gradient(to bottom, #e5e7eb 1px, transparent 1px)
            `,
            backgroundSize: '40px 40px'
          }}
        />
        <div className="absolute top-20 right-10 w-72 h-72 bg-blue-200/10 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-96 h-96 bg-indigo-200/10 rounded-full blur-3xl animate-pulse delay-1000" />
      </div>
      
      <div className="relative container mx-auto px-4 py-12 max-w-6xl">
        {/* Header Section */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center px-4 py-2 bg-blue-50 border border-blue-200 rounded-full text-blue-700 text-sm font-medium mb-6">
            <span className="w-2 h-2 bg-green-500 rounded-full mr-2 animate-pulse"></span>
            {t('taskPost.postYourTask')}
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-gray-900 mb-4">
            {t('taskPost.getHelpFor')}
            <span className="block bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">{t('taskPost.anyTask')}</span>
          </h1>
          <p className="text-xl text-gray-600 max-w-2xl mx-auto">
            {t('taskPost.heroDescription')}
          </p>
        </div>

        <div className="grid lg:grid-cols-3 gap-8">
          {/* Main Form */}
          <div className="lg:col-span-2">
            <Card className="shadow-xl border-0 bg-white/95 backdrop-blur-sm">
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
                {/* Task Title */}
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                    <DocumentTextIcon className="w-5 h-5 text-blue-600" />
                    {t('taskPost.taskTitle')}
                  </label>
                  <Input
                    {...register('title', {
                      required: t('taskPost.titleRequired'),
                      minLength: { value: 5, message: t('taskPost.titleMinLength') }
                    })}
                    placeholder={t('taskPost.titlePlaceholder')}
                    className="h-12 text-lg border-gray-200 focus:ring-2 focus:ring-blue-500"
                    error={errors.title?.message}
                  />
                  <p className="text-sm text-gray-500 flex items-center gap-1">
                    <LightBulbIcon className="w-4 h-4" />
                    {t('taskPost.titleHint')}
                  </p>
                </div>

                {/* Description */}
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                    <DocumentTextIcon className="w-5 h-5 text-blue-600" />
                    {t('taskPost.description')}
                  </label>
                  <textarea
                    {...descriptionRegistration}
                    onBlur={(event) => {
                      descriptionRegistration.onBlur(event);
                      void handleDescriptionBlur();
                    }}
                    rows={6}
                    className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none text-lg"
                    placeholder={t('taskPost.descriptionPlaceholder')}
                  />
                  {errors.description && (
                    <p className="text-sm text-red-600 flex items-center gap-1">
                      <span>⚠️</span> {errors.description.message}
                    </p>
                  )}
                  <TaskDescriptionReviewPanel
                    review={visibleDescriptionReview}
                    onDismiss={dismissDescriptionReview}
                    onContinueWithoutReview={continueWithoutDescriptionReview}
                    onPostOriginal={postOriginalDescription}
                    onSuggestionChange={(suggestedDescription) =>
                      {
                        const current = descriptionReviewRef.current;
                        if (current?.status !== 'vague') return;
                        updateDescriptionReview({ ...current, suggestedDescription });
                      }
                    }
                    onApplySuggestion={() => {
                      if (visibleDescriptionReview?.status === 'vague') {
                        applyDescriptionSuggestion(visibleDescriptionReview.suggestedDescription);
                      }
                    }}
                  />
                  <div className="bg-blue-50 rounded-lg p-3 border border-blue-100">
                    <p className="text-sm text-blue-700 flex items-center gap-2">
                      <LightBulbIcon className="w-4 h-4" />
                      <span className="font-medium">{t('taskPost.proTip')}</span> {t('taskPost.proTipDescription')}
                    </p>
                  </div>
                </div>

                {/* Task Images */}
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                    <PaperClipIcon className="w-5 h-5 text-blue-600" />
                    {t('taskPost.taskImages')}
                  </label>
                  <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
                    <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 cursor-pointer hover:border-blue-300">
                      <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                        {t('taskPost.chooseFiles')}
                      </span>
                      <span className="text-sm text-gray-500">
                        {imageUrls.length > 0
                          ? t('taskPost.filesSelected', { count: imageUrls.length })
                          : t('taskPost.noFilesChosen')}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleTaskImageUpload}
                        disabled={isUploadingImages || imageUrls.length >= 3}
                        className="hidden"
                      />
                    </label>
                    <p className="mt-2 text-xs text-gray-500">
                      {t('taskPost.imagesHint')}
                    </p>
                  </div>
                  <p className="text-sm text-gray-500">{imageUrls.length}/3</p>
                  {isUploadingImages && (
                    <p className="text-sm text-blue-600">{t('taskPost.uploadingImages')}</p>
                  )}
                  {imageUploadError && (
                    <p className="text-sm text-red-600">{imageUploadError}</p>
                  )}
                  {imageUrls.length > 0 && (
                    <div className="grid grid-cols-3 gap-3">
                      {imageUrls.map((url, index) => (
                        <div key={url + index} className="relative">
                          <img
                            src={url}
                            alt={`Task ${index + 1}`}
                            className="h-24 w-full rounded-lg object-cover border"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setImageUrls((prev) => prev.filter((_, i) => i !== index))
                            }
                            className="absolute top-2 right-2 bg-white/90 text-xs px-2 py-1 rounded shadow"
                          >
                            {t('savedTasks.remove')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Category */}
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                      <TagIcon className="w-5 h-5 text-blue-600" />
                      {t('taskPost.category')}
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      {categories.map((cat) => (
                        <label
                          key={cat.value}
                          className={`
                            flex items-center gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all duration-200 group
                            ${watch('category') === cat.value
                              ? 'border-blue-500 bg-blue-50 shadow-md'
                              : 'border-gray-200 hover:border-blue-300 hover:bg-gray-50'
                            }
                          `}
                        >
                          <input
                            type="radio"
                            value={cat.value}
                            {...register('category', { required: 'Category is required' })}
                            className="sr-only"
                          />
                          <div className={`text-2xl group-hover:scale-110 transition-transform duration-200 ${
                            watch('category') === cat.value ? 'scale-110' : ''
                          }`}>
                            {cat.icon}
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-medium text-gray-700">{t(`category.${cat.value}`)}</p>
                            <p className="text-xs text-gray-500">{t('home.categoryTasks', { count: categoryCounts[cat.value] ?? 0 })}</p>
                          </div>
                        </label>
                      ))}
                    </div>
                    {errors.category && (
                      <p className="text-sm text-red-600 flex items-center gap-1">
                        <span>⚠️</span> {errors.category.message}
                      </p>
                    )}
                  </div>

                  {/* Location */}
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                      <MapPinIcon className="w-5 h-5 text-blue-600" />
                      {t('taskPost.location')}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                        <MapPinIcon className="w-5 h-5" />
                      </span>
                      <select
                        {...register('location', { required: t('taskPost.locationRequired') })}
                        className="w-full h-12 text-lg border border-gray-200 rounded-xl pl-11 pr-4 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        defaultValue=""
                      >
                        <option value="" disabled>
                          {t('taskPost.selectDistrict')}
                        </option>
                        {districtOptions.map((district) => (
                          <option key={district} value={district}>
                            {translateLocationLabel(district)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {errors.location && (
                      <p className="text-sm text-red-600 flex items-center gap-1">
                        <span>⚠️</span> {errors.location.message}
                      </p>
                    )}
                    <div className="bg-green-50 rounded-lg p-3 border border-green-100">
                      <p className="text-sm text-green-700 flex items-center gap-2">
                        <UserGroupIcon className="w-4 h-4" />
                        <span className="font-medium">{t('taskPost.localProviders')}</span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Deadline */}
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                      <CalendarIcon className="w-5 h-5 text-blue-600" />
                      {t('taskPost.deadline')}
                    </label>
                    <Input
                      type="datetime-local"
                      min={minDeadlineValue}
                      {...register('deadline', {
                        validate: (value) => {
                          if (!value) return true;
                          const selected = new Date(value);
                          if (Number.isNaN(selected.getTime())) return t('taskPost.invalidDeadline');
                          return selected.getTime() >= Date.now() || t('taskPost.deadlinePast');
                        },
                      })}
                      className="h-12 text-lg border-gray-200 focus:ring-2 focus:ring-blue-500"
                      leftIcon={<CalendarIcon className="w-5 h-5 text-gray-400" />}
                    />
                    {errors.deadline && (
                      <p className="text-sm text-red-600 flex items-center gap-1">
                        <span>⚠️</span> {errors.deadline.message}
                      </p>
                    )}
                    <div className="bg-orange-50 rounded-lg p-3 border border-orange-100">
                      <p className="text-sm text-orange-700 flex items-center gap-2">
                        <ClockIcon className="w-4 h-4" />
                        <span className="font-medium">{t('taskPost.urgentTasks')}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* AI Budget Suggestion */}
                <div className="bg-gradient-to-r from-blue-50 via-indigo-50 to-purple-50 border-2 border-dashed border-blue-200 rounded-2xl p-8">
                  <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
                    <div className="flex items-center">
                      <div className="p-3 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl mr-4 shadow-lg">
                        <SparklesIcon className="w-7 h-7 text-white" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-gray-900">{t('taskPost.aiBudgetSuggestion')}</h3>
                        <p className="text-sm text-gray-600">{t('taskPost.aiBudgetDescription')}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      onClick={handleGetAiBudgetSuggestion}
                      disabled={isGettingAiBudgetSuggestion}
                      className="bg-white border-blue-200 text-blue-600 hover:bg-blue-50 shadow-lg px-6"
                    >
                      {isGettingAiBudgetSuggestion ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current mr-2" />
                          {t('taskPost.analyzing')}
                        </>
                      ) : (
                        <>
                          <SparklesIcon className="w-4 h-4 mr-2" />
                          {t('taskPost.getAiBudget')}
                        </>
                      )}
                    </Button>
                  </div>

                  {aiBudgetSuggestion ? (
                    <div className="bg-white rounded-xl p-6 border-2 border-green-200 shadow-lg">
                      <div className="flex items-center justify-between flex-wrap gap-4">
                        <div>
                          <p className="text-sm text-gray-500 mb-2 flex items-center gap-1">
                            <SparklesIcon className="w-4 h-4" />
                            {t('taskPost.suggestedBudget')}
                          </p>
                          <p className="text-4xl font-bold text-green-600">
                            {aiBudgetSuggestion.suggestedBudget.toLocaleString('en-US')} VND
                          </p>
                          {aiBudgetSuggestion.suggestedMin != null && aiBudgetSuggestion.suggestedMax != null ? (
                            <p className="text-sm text-gray-700 mt-1">
                              {t('taskPost.estimatedBudgetRange')}: {aiBudgetSuggestion.suggestedMin.toLocaleString('en-US')} - {aiBudgetSuggestion.suggestedMax.toLocaleString('en-US')} VND
                            </p>
                          ) : null}
                          <p className="text-sm text-gray-600 mt-2">
                            {aiBudgetSuggestion.explanation || t('taskPost.aiExplanationFallback')}
                          </p>
                          {aiBudgetSuggestion.factorsUsed?.length ? (
                            <p className="text-xs text-gray-500 mt-2">
                              Factors: {aiBudgetSuggestion.factorsUsed.slice(0, 4).join(' · ')}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 bg-green-50 px-4 py-2 rounded-lg">
                          <CheckCircleIcon className="w-6 h-6 text-green-500" />
                          <span className="text-green-700 font-semibold">{t('taskPost.budgetGuidanceReady')}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white/80 rounded-xl p-6 text-center border border-blue-100">
                      <SparklesIcon className="w-12 h-12 text-blue-400 mx-auto mb-3" />
                      <p className="text-gray-700 font-medium mb-2">{t('taskPost.budgetGuidance')}</p>
                      <p className="text-sm text-gray-600">
                        {t('taskPost.budgetGuidanceDescription')}
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                      <CurrencyDollarIcon className="w-5 h-5 text-blue-600" />
                      {t('taskPost.setBudget')}
                    </label>
                    <Controller
                      name="budget"
                      control={control}
                      rules={{
                        required: t('taskPost.budgetRequired'),
                        min: { value: 1, message: t('taskPost.budgetMin') },
                      }}
                      render={({ field }) => (
                        <Input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9,]*"
                          value={formatVndInput(field.value)}
                          onChange={(event) => field.onChange(parseVndInput(event.target.value))}
                          onBlur={field.onBlur}
                          placeholder={t('taskPost.budgetPlaceholder')}
                          className="h-12 text-lg border-gray-200 focus:ring-2 focus:ring-blue-500"
                          leftIcon={<CurrencyDollarIcon className="w-5 h-5 text-gray-400" />}
                          error={errors.budget?.message}
                        />
                      )}
                    />
                    <p className="text-sm text-gray-500 flex items-center gap-1">
                      <ArrowRightIcon className="w-4 h-4" />
                      {t('taskPost.budgetHint')}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                      <UserGroupIcon className="w-5 h-5 text-blue-600" />
                      {t('taskPost.maxBids')}
                    </label>
                    <Input
                      type="number"
                      step="1"
                      {...register('maxBids', {
                        min: { value: 1, message: t('taskPost.bidLimitMin') },
                        max: { value: 100, message: t('taskPost.bidLimitMax') },
                      })}
                      placeholder={t('taskPost.maxBidsPlaceholder')}
                      className="h-12 text-lg border-gray-200 focus:ring-2 focus:ring-blue-500"
                      error={errors.maxBids?.message}
                    />
                    <p className="text-sm text-gray-500">
                      {t('taskPost.maxBidsHint')}
                    </p>
                  </div>
                </div>

                {/* Submit */}
                <div className="flex justify-between items-center pt-8 border-t border-gray-200">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => navigate(-1)}
                    className="border-gray-200 text-gray-600 hover:bg-gray-50 px-6"
                  >
                    {t('profile.cancel')}
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmitting || isPublishingTask}
                    className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-xl px-8 py-3 text-lg font-semibold min-w-[160px]"
                  >
                    {isSubmitting || isPublishingTask ? (
                      <>
                        <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-current mr-2" />
                        {t('taskPost.posting')}
                      </>
                    ) : (
                      <>
                        {t('header.postTask')}
                        <ArrowRightIcon className="w-5 h-5 ml-2" />
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
          
          {/* Sidebar */}
          <div className="space-y-6">
            {/* Tips Card */}
            <Card className="bg-gradient-to-br from-blue-50 to-indigo-50 border-blue-100 shadow-lg">
              <div className="p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-blue-500 rounded-lg">
                    <LightBulbIcon className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="text-lg font-bold text-gray-900">{t('taskPost.quickTips')}</h3>
                </div>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                      <span className="text-green-600 text-sm font-bold">✓</span>
                    </div>
                    <p className="text-sm text-gray-700">{t('taskPost.tipRequirements')}</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                      <span className="text-green-600 text-sm font-bold">✓</span>
                    </div>
                    <p className="text-sm text-gray-700">{t('taskPost.tipPhotos')}</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                      <span className="text-green-600 text-sm font-bold">✓</span>
                    </div>
                    <p className="text-sm text-gray-700">{t('taskPost.tipDeadlines')}</p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
};
